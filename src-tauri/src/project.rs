//! Project file (`.sninja`) access.
//!
//! A project is one SQLite file. Every read and write goes through this
//! module on a short-lived, single connection:
//!
//! * A save is ONE transaction. Either the whole board lands or nothing does —
//!   a crash mid-save can no longer leave tabs without sounds or groups
//!   without members. (tauri-plugin-sql hands out pooled connections, so a
//!   `BEGIN` there could not cover the following statements.)
//! * The journal mode is `DELETE`, not WAL. The project is a single file again:
//!   copying `board.sninja` to another machine carries every committed change,
//!   with no `-wal` sidecar left behind.
//! * No connection stays open between calls, so the file can be copied,
//!   renamed or replaced at any time on every platform.

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::query::Query;
use sqlx::sqlite::{
    SqliteArguments, SqliteConnectOptions, SqliteJournalMode, SqliteRow, SqliteSynchronous,
};
// Statements arrive as text from this app's own webview (`src/utils/db.ts`
// builds them, values are always bound), so `AssertSqlSafe` marks a boundary
// that is trusted by design rather than an unchecked user string.
use sqlx::{
    AssertSqlSafe, Column, ConnectOptions, Connection, Row, Sqlite, SqliteConnection, TypeInfo,
    ValueRef,
};
use std::collections::{HashMap, HashSet};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

use crate::gifcache;

/// Serialises project access inside this process. Reads from `gifcache` use
/// their own read-only connection and rely on `busy_timeout` instead.
static PROJECT_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Block until no project operation (save, copy, extract) is running, or until
/// `limit` has passed. Returns whether the project files are at rest. Called
/// on exit, from outside the async runtime.
pub(crate) fn wait_until_idle(limit: std::time::Duration) -> bool {
    tauri::async_runtime::block_on(async {
        tokio::time::timeout(limit, PROJECT_LOCK.lock())
            .await
            .is_ok()
    })
}

/// Per-session `.bak` copies are skipped above this size (embedded audio can
/// make a project several GB; the in-file snapshots still cover the layout).
const MAX_BACKUP_BYTES: u64 = 512 * 1024 * 1024;
/// Largest audio file stored inside a project. SQLite refuses a single value
/// near 1 GiB, and before this limit one oversized recording made every save
/// of the whole project fail. Larger files stay linked by path instead.
const MAX_EMBED_BYTES: u64 = 256 * 1024 * 1024;
/// Prefix of the error a save returns when the file on disk is not the one
/// this app last read or wrote. The frontend matches on it.
pub const PROJECT_CHANGED: &str = "PROJECT_CHANGED";
/// `PRAGMA quick_check` reads every page. Skip it for very large files.
const MAX_CHECK_BYTES: u64 = 256 * 1024 * 1024;
/// Backups at least this large are copied in chunks so the save can report
/// progress; smaller ones take a single `std::fs::copy`.
const BACKUP_CHUNKED_MIN_BYTES: u64 = 8 * 1024 * 1024;
const BACKUP_CHUNK_BYTES: usize = 1024 * 1024;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn write_options(path: &str) -> SqliteConnectOptions {
    SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Delete)
        .synchronous(SqliteSynchronous::Full)
        .busy_timeout(Duration::from_secs(5))
}

fn read_options(path: &str) -> SqliteConnectOptions {
    SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(false)
        .read_only(true)
        .busy_timeout(Duration::from_secs(5))
}

/// Opens the project for writing, reads from it and closes it again, waiting
/// at most `patience` for another program's lock. Returns whether that worked.
/// The read takes the lock under which SQLite rolls back a journal left by a
/// crash.
async fn open_and_read(path: &str, patience: Duration) -> bool {
    let options = write_options(path)
        .create_if_missing(false)
        .busy_timeout(patience);
    let Ok(mut conn) = options.connect().await else {
        return false;
    };
    let read = sqlx::query("SELECT COUNT(*) FROM sqlite_master")
        .fetch_one(&mut conn)
        .await
        .is_ok();
    let _ = conn.close().await;
    read
}

/// Roll back a transaction that a crash (of this app or the machine) left
/// half-written. SQLite keeps the pages needed for that in `<file>-journal`
/// and repairs the file the next time it is opened for writing; a read-only
/// connection cannot do it and would fail instead. Returns whether a crash
/// was recovered from.
///
/// A journal is also there while another program saves. That is told apart
/// in three ways, because "your last save was interrupted" must not be shown
/// to someone whose save went through.
async fn recover_hot_journal(path: &str) -> bool {
    let journal = format!("{path}-journal");
    let pending = || std::fs::metadata(&journal).is_ok_and(|m| m.len() > 0);
    if !pending() {
        return false;
    }
    let before = stamp_of(path);
    // Nobody holds a lock on what a crash left behind, so it is rolled back
    // without waiting. Having to wait means another program is at work, and
    // the journal is its save in progress. It is waited for, so the read that
    // follows finds the file at rest.
    if !open_and_read(path, Duration::ZERO).await {
        open_and_read(path, Duration::from_secs(5)).await;
        return false;
    }
    // SQLite leaves the journal of a running save alone.
    if pending() {
        return false;
    }
    // A save that ended between the checks above took its journal with it,
    // but counted one transaction more. A rollback never counts up.
    match (before, stamp_of(path)) {
        (Some(before), Some(after)) => after.change_counter <= before.change_counter,
        _ => true,
    }
}

/// Connection for looking at a project. It cannot create the file and cannot
/// change it, whatever SQL is sent through it.
async fn connect_read(path: &str) -> Result<SqliteConnection, String> {
    if !Path::new(path).is_file() {
        return Err(format!("Project not found: {path}"));
    }
    recover_hot_journal(path).await;
    read_options(path)
        .connect()
        .await
        .map_err(|e| format!("Cannot open '{path}': {e}"))
}

/// `sql` without leading whitespace and SQL comments, so a comment cannot hide
/// what a statement does.
fn skip_blank(sql: &str) -> &str {
    let mut rest = sql.trim_start();
    loop {
        if let Some(after) = rest.strip_prefix("--") {
            rest = after
                .split_once('\n')
                .map_or("", |(_, tail)| tail)
                .trim_start();
        } else if let Some(after) = rest.strip_prefix("/*") {
            rest = after
                .split_once("*/")
                .map_or("", |(_, tail)| tail)
                .trim_start();
        } else {
            return rest;
        }
    }
}

/// First keyword of a statement, upper-cased.
fn leading_keyword(sql: &str) -> String {
    skip_blank(sql)
        .chars()
        .take_while(|c| c.is_ascii_alphabetic())
        .map(|c| c.to_ascii_uppercase())
        .collect()
}

/// Whether `sql` holds more than one statement: a `;` with anything but
/// whitespace and comments after it. SQLite would run all of them, and only
/// the first one is looked at by the checks below. String literals, quoted
/// names and comments are skipped, so a `;` inside them does not count.
fn has_second_statement(sql: &str) -> bool {
    let bytes = sql.as_bytes();
    // Every delimiter is ASCII, and no byte of a multi-byte UTF-8 character
    // equals an ASCII byte, so scanning bytes cannot split a character.
    let skip_until = |from: usize, end: &[u8]| -> usize {
        bytes[from..]
            .windows(end.len())
            .position(|window| window == end)
            .map_or(bytes.len(), |at| from + at + end.len())
    };
    let mut i = 0;
    while i < bytes.len() {
        let next = bytes.get(i + 1).copied();
        match bytes[i] {
            quote @ (b'\'' | b'"' | b'`') => {
                i += 1;
                while i < bytes.len() {
                    if bytes[i] == quote {
                        // A doubled quote is an escaped one, not the end.
                        if bytes.get(i + 1) == Some(&quote) {
                            i += 2;
                            continue;
                        }
                        break;
                    }
                    i += 1;
                }
                i += 1;
            }
            b'[' => i = skip_until(i + 1, b"]"),
            b'-' if next == Some(b'-') => i = skip_until(i + 2, b"\n"),
            b'/' if next == Some(b'*') => i = skip_until(i + 2, b"*/"),
            b';' => return !skip_blank(&sql[i + 1..]).is_empty(),
            _ => i += 1,
        }
    }
    false
}

/// SQLite reads a statement up to the first NUL byte and leaves the rest. The
/// driver then asks for "the next statement" at that byte again and again and
/// never returns. Values are bound, not written into the SQL, so no statement
/// this app builds contains one.
fn has_nul(sql: &str) -> bool {
    sql.contains('\0')
}

/// What `project_query` runs: one read, or the one PRAGMA that lists a table's
/// columns. The connection is read-only as well; this keeps the intent
/// visible and the error message useful.
fn is_read_statement(sql: &str) -> bool {
    if has_nul(sql) || has_second_statement(sql) {
        return false;
    }
    match leading_keyword(sql).as_str() {
        "SELECT" | "WITH" => true,
        "PRAGMA" => {
            let rest = skip_blank(sql)["PRAGMA".len()..]
                .trim_start()
                .to_ascii_lowercase();
            rest.strip_prefix("table_info")
                .is_some_and(|args| args.trim_start().starts_with('('))
        }
        _ => false,
    }
}

/// What a save may contain: single statements that change rows or the schema.
///
/// Everything else is refused. `ATTACH` reaches outside the project file,
/// `PRAGMA` changes how it is journaled, `VACUUM` cannot run in a transaction,
/// and `COMMIT`, `ROLLBACK` or `SAVEPOINT` would end the transaction that
/// makes a save all-or-nothing.
fn is_save_statement(sql: &str) -> bool {
    !has_nul(sql)
        && !has_second_statement(sql)
        && matches!(
            leading_keyword(sql).as_str(),
            "INSERT" | "UPDATE" | "DELETE" | "REPLACE" | "CREATE" | "ALTER" | "DROP" | "WITH"
        )
}

async fn connect_write(path: &str) -> Result<SqliteConnection, String> {
    if let Some(parent) = Path::new(path).parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(err)?;
        }
    }
    write_options(path).connect().await.map_err(|e| {
        if classify(&e) == ProjectStatus::Locked {
            // Mostly an older build of this app, which keeps the file open
            // and thereby keeps it from being turned into a single file.
            format!("{IN_USE} ({path})")
        } else {
            format!("Cannot open '{path}': {e}")
        }
    })
}

const IN_USE: &str = "The project is open in another program (an older version of Sound Ninja?). \
                      Close it there and save again.";

/// Refuse to save into a project that stayed in WAL mode. Connecting asks for
/// a single-file journal, and SQLite grants that unless another connection is
/// open: an older build of this app, which keeps one. Writing next to it would
/// back up and stamp a file whose latest changes sit in its `-wal` sidecar.
/// (Usually such a file cannot even be opened for writing, see `connect_write`.)
async fn ensure_single_file(conn: &mut SqliteConnection) -> Result<(), String> {
    let mode: String = sqlx::query("PRAGMA journal_mode")
        .fetch_one(&mut *conn)
        .await
        .map_err(err)?
        .try_get(0)
        .map_err(err)?;
    if mode.eq_ignore_ascii_case("wal") {
        return Err(IN_USE.into());
    }
    Ok(())
}

fn bind_value<'q>(
    query: Query<'q, Sqlite, SqliteArguments>,
    value: &Value,
) -> Query<'q, Sqlite, SqliteArguments> {
    match value {
        Value::Null => query.bind(None::<String>),
        Value::Bool(b) => query.bind(i64::from(*b)),
        Value::Number(n) => match n.as_i64() {
            Some(i) => query.bind(i),
            None => query.bind(n.as_f64().unwrap_or(0.0)),
        },
        Value::String(s) => query.bind(s.as_str()),
        other => query.bind(other.to_string()),
    }
}

fn row_to_json(row: &SqliteRow) -> Map<String, Value> {
    let mut out = Map::new();
    for (i, col) in row.columns().iter().enumerate() {
        let value = match row.try_get_raw(i) {
            Ok(raw) if !raw.is_null() => match raw.type_info().name() {
                "INTEGER" | "BOOLEAN" => row.try_get::<i64, _>(i).map(Value::from).ok(),
                "REAL" => row.try_get::<f64, _>(i).map(Value::from).ok(),
                "TEXT" => row.try_get::<String, _>(i).map(Value::from).ok(),
                // Blobs never travel to the webview.
                "BLOB" => None,
                _ => row
                    .try_get::<String, _>(i)
                    .map(Value::from)
                    .or_else(|_| row.try_get::<i64, _>(i).map(Value::from))
                    .or_else(|_| row.try_get::<f64, _>(i).map(Value::from))
                    .ok(),
            },
            _ => None,
        };
        out.insert(col.name().to_string(), value.unwrap_or(Value::Null));
    }
    out
}

async fn table_exists(conn: &mut SqliteConnection, table: &str) -> bool {
    sqlx::query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
        .bind(table)
        .fetch_optional(conn)
        .await
        .map(|r| r.is_some())
        .unwrap_or(false)
}

fn file_stat(path: &Path) -> Option<(i64, i64)> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    Some((meta.len() as i64, mtime))
}

/// Last path segment, splitting on both separators — a Windows path must still
/// yield its file name when the project is opened on Linux.
pub(crate) fn base_name(path: &str) -> String {
    path.rsplit(['/', '\\'])
        .find(|s| !s.is_empty())
        .unwrap_or("sound")
        .to_string()
}

/// A name stored in a project, made fit to be part of a file name: the
/// characters Windows forbids (`< > : " / \ | ? *`) and control characters
/// become `_`, surrounding whitespace and trailing dots go. Never empty; a
/// name with nothing left is `sound`. With the separators gone the result
/// cannot lead out of the folder it is joined to.
pub(crate) fn safe_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.').to_string();
    if trimmed.is_empty() {
        "sound".into()
    } else {
        trimmed
    }
}

/// SQLite keeps uncommitted or not-yet-merged pages of `<file>` in these.
const SIDECARS: [&str; 3] = ["-journal", "-wal", "-shm"];

fn remove_with_sidecars(path: &str) {
    let _ = std::fs::remove_file(path);
    for suffix in SIDECARS {
        let _ = std::fs::remove_file(format!("{path}{suffix}"));
    }
}

// ── File stamp ────────────────────────────────────────────────────────────────

/// Identity of a project file's committed content. A save compares it with the
/// file on disk to notice that something else (a second instance of the app, a
/// sync tool, the user restoring a copy) changed the project since this app
/// last read or wrote it.
///
/// `change_counter` is SQLite's own file change counter (header bytes 24..28),
/// incremented by every transaction that modifies the file. It notices a save
/// by anything, including builds that know nothing about stamps.
///
/// `save_id` is a random number this app writes with every save, into the
/// header field SQLite reserves for applications (`user_version`, bytes
/// 60..64). The counter alone cannot tell two copies of a project apart that
/// were each saved the same number of times, which is exactly what a sync
/// tool produces when two machines edit the same file; their save ids differ.
///
/// The modification time is carried for display only: network shares and
/// sync tools rewrite it without touching content.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectStamp {
    pub size: u64,
    pub mtime_ms: i64,
    pub change_counter: u32,
    /// 0 on a file no build with save ids has written yet.
    #[serde(default)]
    pub save_id: u32,
}

/// Stamp of the file as it rests on disk. `None` for a missing or empty file,
/// for one too short to hold a header, and for a file in WAL mode: there the
/// header lags behind the `-wal` sidecar and the counter says nothing. The
/// first save folds such a file (left by an older build) into a single file.
///
/// Known gap: until that first save, a change another program makes to a
/// WAL-mode file goes unnoticed, since there is no stamp to compare against.
fn stamp_of(path: &str) -> Option<ProjectStamp> {
    let mut file = std::fs::File::open(path).ok()?;
    let mut header = [0u8; 64];
    file.read_exact(&mut header).ok()?;
    let wal = header[18] == 2 || header[19] == 2;
    if !header.starts_with(b"SQLite format 3\0") || wal {
        return None;
    }
    let (size, mtime_ms) = file_stat(Path::new(path))?;
    let field = |at: usize| {
        u32::from_be_bytes([header[at], header[at + 1], header[at + 2], header[at + 3]])
    };
    Some(ProjectStamp {
        size: size as u64,
        mtime_ms,
        change_counter: field(24),
        save_id: field(60),
    })
}

/// Whether two stamps describe the same committed content.
fn same_content(a: Option<ProjectStamp>, b: Option<ProjectStamp>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => {
            a.size == b.size && a.change_counter == b.change_counter && a.save_id == b.save_id
        }
        (None, None) => true,
        _ => false,
    }
}

/// A number that differs between any two saves, on any two machines. Never 0,
/// which reads as "no save id yet".
fn new_save_id() -> u32 {
    use std::hash::{BuildHasher, Hasher};
    // `RandomState` is seeded from the operating system's random source.
    let mut hasher = std::collections::hash_map::RandomState::new().build_hasher();
    let nanos = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    hasher.write_u128(nanos);
    hasher.write_u32(std::process::id());
    (hasher.finish() as u32).max(1)
}

/// What is at a project's path, without opening it as a database.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectStat {
    pub exists: bool,
    pub size: u64,
    pub stamp: Option<ProjectStamp>,
}

/// Cheap look at a project file: is it there, and which content does it hold.
/// Loading takes it before and after reading, to notice a save by another
/// program in between. Fails when the path cannot be looked at, or is not a
/// file: "nothing there" must stay distinguishable from "cannot tell".
#[tauri::command]
pub async fn project_stat(path: String) -> Result<ProjectStat, String> {
    let _guard = PROJECT_LOCK.lock().await;
    stat(&path)
}

fn stat(path: &str) -> Result<ProjectStat, String> {
    match std::fs::metadata(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(ProjectStat::default()),
        Err(e) => Err(format!("Cannot read '{path}': {e}")),
        Ok(meta) if !meta.is_file() => Err(format!("Not a file: {path}")),
        Ok(meta) => Ok(ProjectStat {
            exists: true,
            size: meta.len(),
            stamp: stamp_of(path),
        }),
    }
}

fn changed_error() -> String {
    format!(
        "{PROJECT_CHANGED}: the project file was changed outside Sound Ninja since it was opened"
    )
}

// ── Inspect ───────────────────────────────────────────────────────────────────

/// What a project file is, as far as opening it is concerned. The frontend
/// offers to restore the backup for `Damaged` only: a file that is merely
/// locked or unreadable right now must never be replaced by an older copy.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ProjectStatus {
    /// Opens and passes the integrity check.
    Ok,
    /// Exists but holds no project yet (empty file, or no tables).
    New,
    /// No file at this path.
    Missing,
    /// Not a database, truncated, or failing the integrity check.
    Damaged,
    /// Another program holds the file.
    Locked,
    /// Could not be read for another reason (permissions, I/O error, drive
    /// gone). Nothing is known about the content.
    #[default]
    Unreadable,
}

/// Sort a failure to open or read a project file by what it says about the
/// file. SQLite reports extended result codes; the low byte is the primary one.
fn classify(error: &sqlx::Error) -> ProjectStatus {
    const SQLITE_BUSY: i32 = 5;
    const SQLITE_LOCKED: i32 = 6;
    const SQLITE_CORRUPT: i32 = 11;
    const SQLITE_NOTADB: i32 = 26;
    /// The file ends before the page being read: it was cut short.
    const SQLITE_IOERR_SHORT_READ: i32 = 522;

    let code = match error {
        sqlx::Error::Database(db) => db.code().and_then(|code| code.parse::<i32>().ok()),
        _ => None,
    };
    match code {
        Some(SQLITE_IOERR_SHORT_READ) => ProjectStatus::Damaged,
        Some(code) => match code & 0xff {
            SQLITE_BUSY | SQLITE_LOCKED => ProjectStatus::Locked,
            SQLITE_CORRUPT | SQLITE_NOTADB => ProjectStatus::Damaged,
            _ => ProjectStatus::Unreadable,
        },
        None => ProjectStatus::Unreadable,
    }
}

/// What `project_inspect` found out about a project file. The frontend decides
/// from it how to open the project, and offers to restore the backup when
/// `status` is `Damaged` and `has_backup` is set.
///
/// A file that is missing, damaged or locked is a result, not an error:
/// `status` says which, and `error` carries the text where there is one.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInspect {
    pub status: ProjectStatus,
    /// A crash had left a half-written save behind; it was rolled back, so the
    /// file holds the state of the last save that completed.
    pub journal_recovered: bool,
    /// For the first save after opening, to detect changes made elsewhere.
    pub stamp: Option<ProjectStamp>,
    pub exists: bool,
    pub size_bytes: u64,
    /// File opens and passes the integrity check (or is empty / missing).
    pub ok: bool,
    pub error: Option<String>,
    /// No tables yet: a brand-new project file.
    pub is_new: bool,
    /// `settings.formatVersion`. `None` on files last written by a build that
    /// predates format versioning.
    pub format_version: Option<i64>,
    pub app_version: Option<String>,
    pub sound_count: i64,
    pub has_backup: bool,
    /// Its sounds and images are files next to it (`meta.folderSync`).
    pub folder_sync: bool,
}

/// Look at a project file without modifying it. The one exception is a journal
/// left by a crash: rolling it back is what makes the file readable at all.
#[tauri::command]
pub async fn project_inspect(path: String) -> Result<ProjectInspect, String> {
    let _guard = PROJECT_LOCK.lock().await;
    Ok(inspect(&path).await)
}

async fn inspect(path: &str) -> ProjectInspect {
    let mut out = ProjectInspect {
        has_backup: Path::new(&format!("{path}.bak")).is_file(),
        ..Default::default()
    };
    let meta = match std::fs::metadata(path) {
        Ok(meta) => meta,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            out.status = ProjectStatus::Missing;
            out.ok = true;
            out.is_new = true;
            return out;
        }
        Err(e) => {
            // Something is there but cannot be looked at (no permission, I/O
            // error): say so instead of reporting a new project that a save
            // would then create. A path whose folder or drive is gone reads
            // as not found on every platform and is reported as missing.
            out.status = ProjectStatus::Unreadable;
            out.exists = true;
            out.error = Some(e.to_string());
            return out;
        }
    };
    out.exists = true;
    if !meta.is_file() {
        // A folder of that name. Its length is 0 on Windows, which must not
        // read as "empty file, new project".
        out.status = ProjectStatus::Unreadable;
        out.error = Some("Not a file".into());
        return out;
    }
    out.size_bytes = meta.len();
    if meta.len() == 0 {
        out.status = ProjectStatus::New;
        out.ok = true;
        out.is_new = true;
        return out;
    }
    out.journal_recovered = recover_hot_journal(path).await;
    let mut conn = match read_options(path).connect().await {
        Ok(c) => c,
        Err(e) => {
            out.status = classify(&e);
            out.error = Some(e.to_string());
            return out;
        }
    };
    let mut failed_check = false;
    let result: Result<(), sqlx::Error> = async {
        let tables: Vec<String> =
            sqlx::query("SELECT name FROM sqlite_master WHERE type = 'table'")
                .fetch_all(&mut conn)
                .await?
                .iter()
                .filter_map(|r| r.try_get::<String, _>(0).ok())
                .collect();
        let has = |t: &str| tables.iter().any(|n| n == t);
        out.is_new = !has("sounds") && !has("settings") && !has("tabs");
        if meta.len() <= MAX_CHECK_BYTES {
            let check: String = sqlx::query("PRAGMA quick_check(1)")
                .fetch_one(&mut conn)
                .await?
                .try_get(0)?;
            if !check.eq_ignore_ascii_case("ok") {
                failed_check = true;
                return Err(sqlx::Error::Protocol(format!("integrity check: {check}")));
            }
        }
        if has("settings") {
            let rows = sqlx::query(
                "SELECT key, value FROM settings WHERE key IN ('formatVersion', 'appVersion')",
            )
            .fetch_all(&mut conn)
            .await?;
            for row in rows {
                let key: String = row.try_get(0)?;
                let value: Option<String> = row.try_get(1)?;
                match key.as_str() {
                    "formatVersion" => {
                        out.format_version = value.and_then(|v| v.trim().parse().ok())
                    }
                    _ => out.app_version = value,
                }
            }
        }
        if has("meta") {
            let value: Option<String> =
                sqlx::query("SELECT value FROM meta WHERE key = 'folderSync'")
                    .fetch_optional(&mut conn)
                    .await?
                    .and_then(|row| row.try_get(0).ok());
            out.folder_sync = value.as_deref() == Some("1");
        }
        if has("sounds") {
            out.sound_count = sqlx::query("SELECT COUNT(*) FROM sounds")
                .fetch_one(&mut conn)
                .await?
                .try_get(0)?;
        }
        Ok(())
    }
    .await;
    let _ = conn.close().await;
    match result {
        Ok(()) => {
            out.ok = true;
            out.status = if out.is_new {
                ProjectStatus::New
            } else {
                ProjectStatus::Ok
            };
            out.stamp = stamp_of(path);
        }
        Err(e) => {
            out.status = if failed_check {
                ProjectStatus::Damaged
            } else {
                classify(&e)
            };
            out.error = Some(e.to_string());
        }
    }
    out
}

// ── Query ─────────────────────────────────────────────────────────────────────

/// Run one SELECT and return the rows as JSON objects. Never creates or
/// changes the file: the connection is read-only and anything but a read is
/// refused before it gets there.
#[tauri::command]
pub async fn project_query(
    path: String,
    sql: String,
    params: Option<Vec<Value>>,
) -> Result<Vec<Map<String, Value>>, String> {
    let _guard = PROJECT_LOCK.lock().await;
    query(&path, &sql, &params.unwrap_or_default()).await
}

/// The work of `project_query`, which takes the project lock around it.
///
/// One row is one JSON object keyed by column name. Blob columns come back as
/// `null`. Fails when `sql` is not a single read statement, when there is no
/// file at `path` (none is created), and when the file cannot be opened or
/// the statement fails. A journal left by a crash is rolled back first.
pub(crate) async fn query(
    path: &str,
    sql: &str,
    params: &[Value],
) -> Result<Vec<Map<String, Value>>, String> {
    if !is_read_statement(sql) {
        return Err(format!(
            "Only SELECT statements can be queried: {}",
            truncate(sql, 80)
        ));
    }
    let mut conn = connect_read(path).await?;
    let mut query = sqlx::query(AssertSqlSafe(sql));
    for p in params {
        query = bind_value(query, p);
    }
    let rows = query.fetch_all(&mut conn).await.map_err(err);
    let _ = conn.close().await;
    Ok(rows?.iter().map(row_to_json).collect())
}

// ── Commit ────────────────────────────────────────────────────────────────────

/// One statement of a save, as the frontend sends it (`src/utils/db.ts`).
/// Values travel in `params` and are bound, never written into `sql`. JSON
/// booleans are stored as 0 or 1; arrays and objects as their JSON text.
///
/// A save takes only single statements that change rows or the schema, see
/// `is_save_statement`. One statement that is not makes the whole save fail
/// before the file is touched.
#[derive(Debug, Deserialize)]
pub struct Statement {
    pub sql: String,
    #[serde(default)]
    pub params: Vec<Value>,
    /// Ignore a failure of this statement (schema upgrades: `ADD COLUMN` on a
    /// column that already exists). The transaction carries on.
    #[serde(default)]
    pub tolerant: bool,
}

/// What a save does besides running its statements: where audio and images
/// are kept, whether a backup is made first, whether progress is reported,
/// and what the file has to look like for the save to go ahead. All fields
/// are optional in the JSON; the default changes nothing about media, makes
/// no backup, reports no progress and saves unconditionally.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitOptions {
    /// `Some(true)`: store every sound file inside the project.
    /// `Some(false)`: drop stored audio. `None`: leave as is.
    pub embed_audio: Option<bool>,
    /// `Some(true)`: keep GIF/image bytes inside the project.
    /// `Some(false)`: move them to the app's image library. `None`: leave as is.
    pub embed_gifs: Option<bool>,
    /// Copy the file to `<path>.bak` before writing.
    #[serde(default)]
    pub backup: bool,
    /// Emit `project_save_progress` events while the save runs.
    #[serde(default)]
    pub progress: bool,
    /// Stamp of the file as this app last saw it (from `project_inspect` or
    /// the previous save). When given and the file on disk differs, the save
    /// is refused with [`PROJECT_CHANGED`] and nothing is written. `None`
    /// saves unconditionally.
    #[serde(default)]
    pub expected_stamp: Option<ProjectStamp>,
    /// The caller found no project at this path (no file, or one without any
    /// table) and is about to create it. If the file holds tables by the time
    /// the save has the write lock, something else put a project there, and
    /// the save is refused with [`PROJECT_CHANGED`] instead of writing an
    /// empty board over it.
    #[serde(default)]
    pub expect_new: bool,
    /// A folder project: images that are not kept inside the file go to the
    /// `gifs` folder next to it instead of the app's image library, so the
    /// project folder is complete on its own.
    #[serde(default)]
    pub gifs_beside: bool,
}

// ── Save progress ─────────────────────────────────────────────────────────────

/// Event the frontend listens to while a save with `progress: true` runs.
const SAVE_PROGRESS_EVENT: &str = "project_save_progress";
/// Minimum gap between two progress events inside one phase.
const PROGRESS_INTERVAL_MS: u64 = 80;
/// Work units are bytes. A statement counts as a small fixed amount, an image
/// as a typical image size, so the phases weigh in roughly by their real cost.
const STATEMENT_UNITS: u64 = 4096;
const IMAGE_UNITS: u64 = 256 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    Backup,
    Board,
    Audio,
    Images,
    Finalizing,
}

impl Phase {
    /// In discriminant order, so `Phase::ALL[phase as usize] == phase`.
    const ALL: [Phase; 5] = [
        Phase::Backup,
        Phase::Board,
        Phase::Audio,
        Phase::Images,
        Phase::Finalizing,
    ];

    fn as_str(self) -> &'static str {
        match self {
            Phase::Backup => "backup",
            Phase::Board => "board",
            Phase::Audio => "audio",
            Phase::Images => "images",
            Phase::Finalizing => "finalizing",
        }
    }
}

/// Payload of `SAVE_PROGRESS_EVENT`. `done` / `total` / `percent` describe
/// the whole save, not the current phase.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProgress {
    pub path: String,
    pub phase: &'static str,
    pub done: u64,
    pub total: u64,
    pub percent: u32,
}

struct ProgressState {
    sink: Box<dyn Fn(SaveProgress) + Send + Sync>,
    path: String,
    started: Instant,
    /// Milliseconds after `started` at which the last throttled event went out.
    last_emit_ms: AtomicU64,
    done: AtomicU64,
    /// Expected work per phase, indexed like [`Phase::ALL`]. Their sum is the
    /// total; a phase replaces its entry once it knows its real workload.
    planned: [AtomicU64; 5],
    /// Highest percent reported so far; reports never go below it.
    percent: AtomicU32,
    /// Index into [`Phase::ALL`].
    phase: AtomicUsize,
}

impl ProgressState {
    /// Units of work planned over all phases.
    fn total(&self) -> u64 {
        self.planned
            .iter()
            .map(|units| units.load(Ordering::Relaxed))
            .sum()
    }

    /// Report the current state. Stays at 99 or below: 100 is reserved for
    /// [`Progress::finish`], after the transaction is on disk.
    fn emit(&self) {
        let total = self.total();
        let done = self.done.load(Ordering::Relaxed).min(total);
        // Nothing planned yet reads as 0 %, not as a division by zero.
        let ratio = done.saturating_mul(99).checked_div(total).unwrap_or(0);
        self.send(done, total, ratio.min(99) as u32);
    }

    fn send(&self, done: u64, total: u64, percent: u32) {
        // `fetch_max` keeps the reported percent monotonic even when the total
        // is corrected upwards in the middle of a save.
        let percent = self
            .percent
            .fetch_max(percent, Ordering::Relaxed)
            .max(percent);
        let phase = Phase::ALL[self.phase.load(Ordering::Relaxed).min(Phase::ALL.len() - 1)];
        (self.sink)(SaveProgress {
            path: self.path.clone(),
            phase: phase.as_str(),
            done,
            total,
            percent,
        });
    }
}

/// Optional progress reporting for one save. Cheap to clone, so the backup
/// copy on the blocking pool can report bytes too. Every method is a no-op
/// when progress was not requested.
#[derive(Clone, Default)]
pub(crate) struct Progress {
    state: Option<Arc<ProgressState>>,
}

impl Progress {
    /// No reporting: nothing is emitted and no pre-pass runs.
    pub(crate) fn none() -> Self {
        Self::default()
    }

    pub(crate) fn new(path: &str, sink: impl Fn(SaveProgress) + Send + Sync + 'static) -> Self {
        Self {
            state: Some(Arc::new(ProgressState {
                sink: Box::new(sink),
                path: path.to_owned(),
                started: Instant::now(),
                last_emit_ms: AtomicU64::new(0),
                done: AtomicU64::new(0),
                planned: Default::default(),
                percent: AtomicU32::new(0),
                phase: AtomicUsize::new(0),
            })),
        }
    }

    fn enabled(&self) -> bool {
        self.state.is_some()
    }

    /// Set the work a phase is expected to do: the estimate before the save
    /// starts, then the real figure once the phase has looked at its input.
    fn plan(&self, phase: Phase, units: u64) {
        if let Some(state) = &self.state {
            state.planned[phase as usize].store(units, Ordering::Relaxed);
        }
    }

    /// Enter a phase. Always emits, so the frontend can label what is running
    /// even when the phase is over before the throttle would let an event out.
    fn begin(&self, phase: Phase) {
        if let Some(state) = &self.state {
            state.phase.store(phase as usize, Ordering::Relaxed);
            state.emit();
        }
    }

    /// Record `units` of finished work; emits at most every
    /// [`PROGRESS_INTERVAL_MS`].
    fn advance(&self, units: u64) {
        let Some(state) = &self.state else { return };
        state.done.fetch_add(units, Ordering::Relaxed);
        let now_ms = state.started.elapsed().as_millis() as u64;
        let last = state.last_emit_ms.load(Ordering::Relaxed);
        if now_ms.saturating_sub(last) < PROGRESS_INTERVAL_MS {
            return;
        }
        // Only the caller that wins the exchange emits for this interval.
        if state
            .last_emit_ms
            .compare_exchange(last, now_ms, Ordering::Relaxed, Ordering::Relaxed)
            .is_ok()
        {
            state.emit();
        }
    }

    /// The save is on disk: report 100 %.
    fn finish(&self) {
        if let Some(state) = &self.state {
            state
                .phase
                .store(Phase::Finalizing as usize, Ordering::Relaxed);
            let total = state.total();
            state.done.store(total, Ordering::Relaxed);
            state.send(total, total, 100);
        }
    }
}

/// Wall-clock time per phase for `SN_PERF` output.
struct PhaseTimer {
    started: Instant,
    lap: Instant,
    laps: Vec<(&'static str, f64)>,
}

impl PhaseTimer {
    fn new() -> Self {
        let now = Instant::now();
        Self {
            started: now,
            lap: now,
            laps: Vec::new(),
        }
    }

    /// Close the span since the previous lap under `name`.
    fn lap(&mut self, name: &'static str) {
        self.laps.push((name, crate::perf::ms_since(self.lap)));
        self.lap = Instant::now();
    }

    fn log(&self, path: &str) {
        crate::perf::log(|| {
            let phases: Vec<String> = self
                .laps
                .iter()
                .map(|(name, ms)| format!("{name}={ms:.1}ms"))
                .collect();
            format!(
                "commit {} total={:.1}ms '{path}'",
                phases.join(" "),
                crate::perf::ms_since(self.started)
            )
        });
    }
}

/// What a save that went through did. Problems that did not stop the save
/// are listed here instead of failing it: sounds that could not be embedded
/// and a backup that could not be written. The frontend tells the user about
/// them and keeps `stamp` for the next save.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitReport {
    pub embedded_audio: u32,
    pub embedded_bytes: u64,
    /// Sounds that could not be embedded: file missing and no stored copy.
    pub missing_audio: Vec<String>,
    /// Sounds left out because their file exceeds `MAX_EMBED_BYTES`. They
    /// stay on the board, linked by path.
    pub oversized_audio: Vec<String>,
    pub backup_written: bool,
    pub backup: BackupOutcome,
    /// Why the backup failed, when it did. The save itself still went through.
    pub backup_error: Option<String>,
    /// The file after this save: pass it as `expected_stamp` of the next one.
    pub stamp: Option<ProjectStamp>,
}

/// What happened to the `.bak` copy of a save.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum BackupOutcome {
    #[default]
    NotRequested,
    /// Nothing to back up: the project file did not exist yet or was empty.
    SkippedNew,
    /// The file is larger than `MAX_BACKUP_BYTES`; duplicating it on every
    /// save would cost more than it protects.
    SkippedLarge,
    Written,
    /// Copying failed (disk full, no permission). See `backup_error`.
    Failed,
}

/// Directories used when moving GIFs in and out of a project.
#[derive(Debug, Clone, Default)]
pub(crate) struct GifDirs {
    pub library: Option<PathBuf>,
    pub cache: Option<PathBuf>,
}

/// Apply `statements` as one atomic transaction, then sync embedded media.
#[tauri::command]
pub async fn project_commit(
    app: AppHandle,
    path: String,
    statements: Vec<Statement>,
    options: Option<CommitOptions>,
) -> Result<CommitReport, String> {
    let options = options.unwrap_or_default();
    let beside = options
        .gifs_beside
        .then(|| crate::foldersync::gifs_dir_of(&path))
        .flatten()
        .filter(|dir| std::fs::create_dir_all(dir).is_ok());
    let dirs = GifDirs {
        library: beside.or_else(|| gifcache::library_dir(&app).ok()),
        cache: gifcache::cache_dir(&app).ok(),
    };
    let _guard = PROJECT_LOCK.lock().await;
    if !options.progress {
        return commit(&path, &statements, &options, &dirs).await;
    }
    let progress = Progress::new(&path, move |update| {
        let _ = app.emit(SAVE_PROGRESS_EVENT, update);
    });
    commit_with(&path, &statements, &options, &dirs, &progress).await
}

/// A save without progress events.
pub(crate) async fn commit(
    path: &str,
    statements: &[Statement],
    options: &CommitOptions,
    dirs: &GifDirs,
) -> Result<CommitReport, String> {
    commit_with(path, statements, options, dirs, &Progress::none()).await
}

/// Size of the file a backup would copy, or the reason no backup is made.
fn plan_backup(path: &str, options: &CommitOptions) -> Result<u64, BackupOutcome> {
    if !options.backup {
        return Err(BackupOutcome::NotRequested);
    }
    match std::fs::metadata(path).map(|m| m.len()) {
        Ok(0) | Err(_) => Err(BackupOutcome::SkippedNew),
        Ok(len) if len > MAX_BACKUP_BYTES => Err(BackupOutcome::SkippedLarge),
        Ok(len) => Ok(len),
    }
}

/// Where a backup is written before it replaces `dst`.
fn partial_backup_path(dst: &Path) -> PathBuf {
    let mut partial = dst.as_os_str().to_owned();
    partial.push(".partial");
    PathBuf::from(partial)
}

/// Copy `src` to `partial` and flush the copy to disk. Files of at least
/// `chunked_min_bytes` are copied in chunks and report each chunk to
/// `on_bytes`; smaller ones report once. A failed copy removes `partial`.
/// The previous backup is not touched here: see [`promote_backup`].
fn copy_backup(
    src: &Path,
    partial: &Path,
    chunked_min_bytes: u64,
    mut on_bytes: impl FnMut(u64),
) -> std::io::Result<()> {
    let copy = |on_bytes: &mut dyn FnMut(u64)| -> std::io::Result<()> {
        if std::fs::metadata(src)?.len() < chunked_min_bytes {
            on_bytes(std::fs::copy(src, partial)?);
            // Flushing needs a writable handle on Windows.
            std::fs::OpenOptions::new()
                .write(true)
                .open(partial)?
                .sync_all()
        } else {
            let mut reader = std::fs::File::open(src)?;
            let mut writer = std::fs::File::create(partial)?;
            let mut chunk = vec![0u8; BACKUP_CHUNK_BYTES];
            loop {
                let read = reader.read(&mut chunk)?;
                if read == 0 {
                    break;
                }
                writer.write_all(&chunk[..read])?;
                on_bytes(read as u64);
            }
            writer.sync_all()
        }
    };
    let result = copy(&mut on_bytes);
    if result.is_err() {
        let _ = std::fs::remove_file(partial);
    }
    result
}

/// Make a finished copy the backup. Up to this rename the previous backup is
/// still in place, so a copy that failed or cannot be trusted costs nothing.
fn promote_backup(partial: &Path, dst: &Path) -> std::io::Result<()> {
    let result = std::fs::rename(partial, dst);
    if result.is_err() {
        let _ = std::fs::remove_file(partial);
    }
    result
}

/// Copy the project to `partial` for the backup and make sure the copy is a
/// sound database. Returns the stamp of the content that was copied, or the
/// reason there is no usable copy (`partial` is gone then).
///
/// A read lock is held while copying: other programs can still read the
/// project, but none can write into the file, so the copy cannot be torn.
/// The copy is then checked on its own. Without that, a project that went bad
/// since it was opened would replace the one good backup with a bad one.
async fn copy_backup_at_rest(
    conn: &mut SqliteConnection,
    path: &str,
    partial: &Path,
    progress: &Progress,
) -> Result<Option<ProjectStamp>, String> {
    sqlx::query("BEGIN")
        .execute(&mut *conn)
        .await
        .map_err(err)?;
    let copied: Result<Option<ProjectStamp>, String> = async {
        // The lock is taken by the first read, not by BEGIN.
        sqlx::query("SELECT COUNT(*) FROM sqlite_master")
            .fetch_one(&mut *conn)
            .await
            .map_err(err)?;
        let resting = stamp_of(path);
        let (src, dst) = (PathBuf::from(path), partial.to_path_buf());
        let reporter = progress.clone();
        // A large project takes seconds to copy; keep that off the async thread.
        tauri::async_runtime::spawn_blocking(move || {
            copy_backup(&src, &dst, BACKUP_CHUNKED_MIN_BYTES, |bytes| {
                reporter.advance(bytes)
            })
        })
        .await
        .map_err(err)?
        .map_err(err)?;
        Ok(resting)
    }
    .await;
    let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
    let resting = match copied {
        Ok(resting) => resting,
        Err(e) => {
            let _ = std::fs::remove_file(partial);
            return Err(e);
        }
    };

    let partial_str = partial.to_string_lossy().into_owned();
    let small = std::fs::metadata(partial).is_ok_and(|m| m.len() <= MAX_CHECK_BYTES);
    if small {
        let verdict: Result<String, sqlx::Error> = async {
            let mut copy = read_options(&partial_str).connect().await?;
            let row = sqlx::query("PRAGMA quick_check(1)")
                .fetch_one(&mut copy)
                .await;
            let _ = copy.close().await;
            row?.try_get(0)
        }
        .await;
        let problem = match verdict {
            Ok(text) if text.eq_ignore_ascii_case("ok") => None,
            Ok(text) => Some(text),
            Err(e) => Some(e.to_string()),
        };
        if let Some(problem) = problem {
            remove_with_sidecars(&partial_str);
            return Err(format!(
                "The project file fails its integrity check ({problem}). The previous backup was kept."
            ));
        }
    }
    Ok(resting)
}

/// Expected audio bytes and image units of a save, from the project as it is
/// on disk before the save. Only an estimate: the statements of this save may
/// add or remove sounds. The phases replace it with their real workload.
async fn estimate_media_work(
    path: &str,
    statements: &[Statement],
    options: &CommitOptions,
) -> (u64, u64) {
    let wants_audio = options.embed_audio == Some(true);
    if !wants_audio && options.embed_gifs.is_none() {
        return (0, 0);
    }

    // Sounds already in the project, with the stamp of their stored copy.
    let mut known: Vec<(String, Option<(i64, i64)>)> = Vec::new();
    let mut images = 0u64;
    let has_file = std::fs::metadata(path)
        .map(|m| m.len() > 0)
        .unwrap_or(false);
    if has_file {
        if let Ok(mut conn) = read_options(path).connect().await {
            if wants_audio && table_exists(&mut conn, "sounds").await {
                let sql = if table_exists(&mut conn, "media").await {
                    "SELECT s.path, m.src_size, m.src_mtime FROM sounds s
                     LEFT JOIN media m ON m.sound_id = s.sound_id
                     WHERE s.sound_id IS NOT NULL AND s.sound_id != ''"
                } else {
                    "SELECT path, NULL, NULL FROM sounds
                     WHERE sound_id IS NOT NULL AND sound_id != ''"
                };
                if let Ok(rows) = sqlx::query(sql).fetch_all(&mut conn).await {
                    known = rows
                        .iter()
                        .filter_map(|r| {
                            let path: String = r.try_get(0).ok()?;
                            let size: Option<i64> = r.try_get(1).ok()?;
                            let mtime: Option<i64> = r.try_get(2).ok()?;
                            Some((path, size.zip(mtime)))
                        })
                        .collect();
                }
            }
            if table_exists(&mut conn, "gif_blobs").await {
                let sql = match options.embed_gifs {
                    Some(true) if table_exists(&mut conn, "sounds").await => Some(
                        "SELECT COUNT(DISTINCT gif_id) FROM sounds
                         WHERE gif_id IS NOT NULL AND gif_id != ''
                           AND gif_id NOT IN (SELECT id FROM gif_blobs)",
                    ),
                    Some(false) => Some("SELECT COUNT(*) FROM gif_blobs"),
                    _ => None,
                };
                if let Some(sql) = sql {
                    if let Ok(row) = sqlx::query(sql).fetch_one(&mut conn).await {
                        images = row.try_get::<i64, _>(0).unwrap_or(0).max(0) as u64;
                    }
                }
            }
            let _ = conn.close().await;
        }
    }
    let mut audio = 0;
    if wants_audio {
        // Sounds this save adds are not in the file yet. Their paths travel as
        // parameters of the statements that write the `sounds` table, so any
        // such parameter that names an existing file is counted as well.
        let mut candidates: Vec<String> = statements
            .iter()
            .filter(|s| s.sql.to_ascii_lowercase().contains("sounds"))
            .flat_map(|s| s.params.iter())
            .filter_map(Value::as_str)
            .filter(|p| p.contains(['/', '\\']))
            .map(str::to_owned)
            .collect();
        candidates.sort_unstable();
        candidates.dedup();
        audio = tauri::async_runtime::spawn_blocking(move || {
            let mut seen: HashSet<&str> = HashSet::new();
            let mut bytes = 0u64;
            for (path, stored) in &known {
                seen.insert(path.as_str());
                if let Some(stat) = file_stat(Path::new(path)) {
                    if *stored != Some(stat) {
                        bytes += stat.0 as u64;
                    }
                }
            }
            for path in &candidates {
                if seen.insert(path.as_str()) {
                    if let Some((size, _)) = file_stat(Path::new(path)) {
                        bytes += size as u64;
                    }
                }
            }
            bytes
        })
        .await
        .unwrap_or(0);
    }
    (audio, images * IMAGE_UNITS)
}

/// [`commit`] with progress reporting. With [`Progress::none`] this does
/// exactly what a plain commit does.
pub(crate) async fn commit_with(
    path: &str,
    statements: &[Statement],
    options: &CommitOptions,
    dirs: &GifDirs,
    progress: &Progress,
) -> Result<CommitReport, String> {
    if let Some(refused) = statements.iter().find(|s| !is_save_statement(&s.sql)) {
        return Err(format!(
            "Statement not allowed in a project save: {}",
            truncate(&refused.sql, 80)
        ));
    }
    // Checked before the file is opened for writing: a save that is going to
    // be refused must not create or touch anything.
    if options.expected_stamp.is_some() && !same_content(options.expected_stamp, stamp_of(path)) {
        return Err(changed_error());
    }

    let mut timer = PhaseTimer::new();
    let mut report = CommitReport::default();
    let backup_plan = plan_backup(path, options);
    if progress.enabled() {
        // The whole workload is laid out before the first event, so the
        // percentage describes the save as a whole from the start.
        let (audio, images) = estimate_media_work(path, statements, options).await;
        progress.plan(Phase::Backup, backup_plan.unwrap_or(0));
        progress.plan(Phase::Board, statements.len() as u64 * STATEMENT_UNITS);
        progress.plan(Phase::Audio, audio);
        progress.plan(Phase::Images, images);
        timer.lap("estimate");
    }

    // Opening for writing folds a journal left by a crash, or the `-wal`
    // sidecar of an older build, into the file. From here on the project rests
    // in one file, which is what the backup below must copy.
    let mut conn = connect_write(path).await?;

    let backup_path = format!("{path}.bak");
    let partial = partial_backup_path(Path::new(&backup_path));
    let save_id = new_save_id();
    let mut shrink = false;
    // The file as this save found it, read while holding the write lock.
    let mut before: Option<ProjectStamp> = None;
    let result: Result<(), String> = async {
        ensure_single_file(&mut conn).await?;

        // The copy for the backup is taken before the write lock, so readers
        // are not held up longer than needed. It replaces the previous `.bak`
        // only at the very end, after the save went through.
        let mut copied: Option<Option<ProjectStamp>> = None;
        match backup_plan {
            Err(outcome) => report.backup = outcome,
            Ok(_) => {
                progress.begin(Phase::Backup);
                match copy_backup_at_rest(&mut conn, path, &partial, progress).await {
                    Ok(resting) => copied = Some(resting),
                    Err(e) => {
                        report.backup = BackupOutcome::Failed;
                        report.backup_error = Some(e);
                    }
                }
                timer.lap("backup");
            }
        }

        // IMMEDIATE takes the write lock now, not at the first write. From
        // here until the commit nothing else can change the file, so this is
        // where the caller's stamp is compared: a check made any earlier
        // could pass while another program's save was still on its way in.
        let mut tx = conn.begin_with("BEGIN IMMEDIATE").await.map_err(err)?;
        let now = stamp_of(path);
        if options.expected_stamp.is_some() && !same_content(options.expected_stamp, now) {
            return Err(changed_error());
        }
        if options.expect_new {
            let tables: i64 =
                sqlx::query("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table'")
                    .fetch_one(&mut *tx)
                    .await
                    .map_err(err)?
                    .try_get(0)
                    .map_err(err)?;
            if tables > 0 {
                return Err(changed_error());
            }
        }
        before = now;
        let mut backup_ready = false;
        if let Some(resting) = copied {
            if same_content(resting, now) {
                backup_ready = true;
            } else {
                // Something was saved between the copy and the lock. The copy
                // is of a state that is not the one being replaced.
                let _ = std::fs::remove_file(&partial);
                report.backup = BackupOutcome::Failed;
                report.backup_error =
                    Some("The project file changed while it was being copied.".into());
            }
        }
        progress.begin(Phase::Board);
        for stmt in statements {
            let mut query = sqlx::query(AssertSqlSafe(stmt.sql.as_str()));
            for p in &stmt.params {
                query = bind_value(query, p);
            }
            if let Err(e) = query.execute(&mut *tx).await {
                if !stmt.tolerant {
                    return Err(format!("{e} — in: {}", truncate(&stmt.sql, 120)));
                }
            }
            progress.advance(STATEMENT_UNITS);
        }
        timer.lap("board");
        if options.embed_audio == Some(true) {
            progress.begin(Phase::Audio);
            embed_audio(&mut tx, &mut report, progress).await?;
            timer.lap("audio");
        } else if options.embed_audio == Some(false) && table_exists(&mut tx, "media").await {
            let gone = sqlx::query("DELETE FROM media")
                .execute(&mut *tx)
                .await
                .map_err(err)?;
            shrink = gone.rows_affected() > 0;
            timer.lap("audio");
        }
        if options.embed_gifs == Some(true) {
            progress.begin(Phase::Images);
            import_gifs(&mut tx, dirs, progress).await?;
            timer.lap("images");
        } else if options.embed_gifs == Some(false) {
            progress.begin(Phase::Images);
            shrink |= externalize_gifs(&mut tx, dirs, progress).await?;
            timer.lap("images");
        }
        progress.begin(Phase::Finalizing);
        // Part of the transaction: the id lands with the save or not at all.
        sqlx::query(AssertSqlSafe(format!(
            "PRAGMA user_version = {}",
            save_id as i32
        )))
        .execute(&mut *tx)
        .await
        .map_err(err)?;
        tx.commit().await.map_err(err)?;
        // Only now that the save is on disk does the copy of the previous
        // state become the backup. A save that fails keeps the old backup.
        if backup_ready {
            match promote_backup(&partial, Path::new(&backup_path)) {
                Ok(()) => {
                    report.backup = BackupOutcome::Written;
                    report.backup_written = true;
                }
                Err(e) => {
                    report.backup = BackupOutcome::Failed;
                    report.backup_error = Some(e.to_string());
                }
            }
        }
        Ok(())
    }
    .await;

    // What the file's change counter reads now that this save is in it.
    let committed = before.map(|found| found.change_counter.wrapping_add(1));
    // Reclaim the space the removed blobs held. Best effort. The write lock is
    // free between the commit and here; if another program saved in that gap
    // the file is no longer ours to rewrite.
    let still_ours = || {
        committed.is_none_or(|counter| {
            stamp_of(path)
                .is_some_and(|now| now.change_counter == counter && now.save_id == save_id)
        })
    };
    let vacuumed = result.is_ok()
        && shrink
        && still_ours()
        && sqlx::query("VACUUM").execute(&mut conn).await.is_ok();
    let _ = conn.close().await;
    if !report.backup_written {
        // No copy was made, or the save stopped before it could be used.
        let _ = std::fs::remove_file(&partial);
    }
    timer.lap("finalize");
    timer.log(path);
    if result.is_ok() {
        report.stamp = stamp_of(path).map(|mut after| {
            // The lock is gone by now, so this read could already show a save
            // by another program. The stamp handed back therefore describes
            // what THIS save wrote: its save id, and one transaction more
            // than it found (two when it compacted the file, which is a
            // transaction of its own). If the file holds anything else by the
            // next save, that save is refused instead of overwriting it.
            after.save_id = save_id;
            if let Some(counter) = committed {
                after.change_counter = counter.wrapping_add(u32::from(vacuumed));
            }
            after
        });
        progress.finish();
    }
    result.map(|()| report)
}

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        format!("{}…", s.chars().take(max).collect::<String>())
    }
}

async fn ensure_media_table(conn: &mut SqliteConnection) -> Result<(), String> {
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS media (
            sound_id TEXT PRIMARY KEY,
            file_name TEXT NOT NULL,
            byte_len INTEGER NOT NULL,
            src_size INTEGER,
            src_mtime INTEGER,
            data BLOB NOT NULL
        )",
    )
    .execute(conn)
    .await
    .map(|_| ())
    .map_err(err)
}

/// One sound whose file has to be (re)stored in `media`.
struct EmbedJob {
    path: String,
    id: String,
    size: i64,
    mtime: i64,
}

/// What a save has to do about the audio of each sound.
#[derive(Default)]
struct EmbedPlan {
    /// Files that changed since their stored copy and must be read in.
    jobs: Vec<EmbedJob>,
    /// Paths whose file is gone while nothing is stored for the sound.
    missing: Vec<String>,
    /// Paths whose file is larger than the limit. They are not stored.
    oversized: Vec<String>,
}

/// Decide per sound whether its file must be stored. Unchanged files (same
/// size and modification time as the stored copy) yield nothing.
fn plan_embed(
    sounds: Vec<(String, String)>,
    stored: &HashMap<String, (Option<i64>, Option<i64>)>,
    max_bytes: u64,
) -> EmbedPlan {
    let mut plan = EmbedPlan::default();
    for (path, id) in sounds {
        match file_stat(Path::new(&path)) {
            None => {
                if !stored.contains_key(&id) {
                    plan.missing.push(path);
                }
            }
            Some((size, _)) if size as u64 > max_bytes => plan.oversized.push(path),
            Some((size, mtime)) => {
                if stored.get(&id) != Some(&(Some(size), Some(mtime))) {
                    plan.jobs.push(EmbedJob {
                        path,
                        id,
                        size,
                        mtime,
                    });
                }
            }
        }
    }
    plan
}

/// Read a whole file unless it is longer than `max_bytes` (`None` then). The
/// limit holds for what is actually read, not for what a `stat` said earlier.
fn read_capped(path: &Path, max_bytes: u64) -> std::io::Result<Option<Vec<u8>>> {
    let file = std::fs::File::open(path)?;
    let expected = file.metadata().map_or(0, |m| m.len()).min(max_bytes);
    let mut bytes = Vec::with_capacity(expected as usize);
    file.take(max_bytes.saturating_add(1))
        .read_to_end(&mut bytes)?;
    Ok((bytes.len() as u64 <= max_bytes).then_some(bytes))
}

/// Store each sound's audio file in `media`, keyed by the sound's stable id.
/// Files whose size and mtime match the stored copy are skipped, so a normal
/// save costs one `stat` per sound.
async fn embed_audio(
    conn: &mut SqliteConnection,
    report: &mut CommitReport,
    progress: &Progress,
) -> Result<(), String> {
    ensure_media_table(conn).await?;
    let sounds = sqlx::query(
        "SELECT path, sound_id FROM sounds WHERE sound_id IS NOT NULL AND sound_id != ''",
    )
    .fetch_all(&mut *conn)
    .await
    .map_err(err)?;
    let stored: HashMap<String, (Option<i64>, Option<i64>)> =
        sqlx::query("SELECT sound_id, src_size, src_mtime FROM media")
            .fetch_all(&mut *conn)
            .await
            .map_err(err)?
            .iter()
            .filter_map(|r| {
                Some((
                    r.try_get::<String, _>(0).ok()?,
                    (r.try_get(1).ok()?, r.try_get(2).ok()?),
                ))
            })
            .collect();

    let mut pairs = Vec::with_capacity(sounds.len());
    for row in &sounds {
        let path: String = row.try_get(0).map_err(err)?;
        let id: String = row.try_get(1).map_err(err)?;
        pairs.push((path, id));
    }
    // One hop to the blocking pool for every stat, instead of stalling the
    // async thread once per sound.
    let (plan, stored) = tauri::async_runtime::spawn_blocking(move || {
        (plan_embed(pairs, &stored, MAX_EMBED_BYTES), stored)
    })
    .await
    .map_err(err)?;
    let EmbedPlan {
        jobs,
        missing,
        oversized,
    } = plan;
    report.missing_audio.extend(missing);
    report.oversized_audio.extend(oversized);
    // Now the real workload is known: exactly the files that will be read.
    progress.plan(Phase::Audio, jobs.iter().map(|j| j.size as u64).sum());

    for job in jobs {
        let read_path = job.path.clone();
        let bytes = tauri::async_runtime::spawn_blocking(move || {
            read_capped(Path::new(&read_path), MAX_EMBED_BYTES)
        })
        .await
        .map_err(err)?;
        let bytes = match bytes {
            Ok(Some(b)) => b,
            Ok(None) => {
                // Grew past the limit after it was measured (a recording
                // still being written, say).
                report.oversized_audio.push(job.path);
                progress.advance(job.size as u64);
                continue;
            }
            Err(_) => {
                if !stored.contains_key(&job.id) {
                    report.missing_audio.push(job.path);
                }
                progress.advance(job.size as u64);
                continue;
            }
        };
        report.embedded_audio += 1;
        report.embedded_bytes += bytes.len() as u64;
        sqlx::query(
            "INSERT OR REPLACE INTO media (sound_id, file_name, byte_len, src_size, src_mtime, data)
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(&job.id)
        .bind(base_name(&job.path))
        .bind(bytes.len() as i64)
        .bind(job.size)
        .bind(job.mtime)
        .bind(bytes)
        .execute(&mut *conn)
        .await
        .map_err(err)?;
        progress.advance(job.size as u64);
    }

    sqlx::query(
        "DELETE FROM media WHERE sound_id NOT IN
           (SELECT sound_id FROM sounds WHERE sound_id IS NOT NULL)",
    )
    .execute(&mut *conn)
    .await
    .map_err(err)?;
    Ok(())
}

/// Pull image bytes a sound references back into `gif_blobs` when they only
/// exist in the app library / cache (project saved without embedded images, or
/// an undo restored a button background whose blob was already collected).
async fn import_gifs(
    conn: &mut SqliteConnection,
    dirs: &GifDirs,
    progress: &Progress,
) -> Result<(), String> {
    if !table_exists(conn, "gif_blobs").await || !table_exists(conn, "sounds").await {
        return Ok(());
    }
    let missing: Vec<String> = sqlx::query(
        "SELECT DISTINCT gif_id FROM sounds
         WHERE gif_id IS NOT NULL AND gif_id != ''
           AND gif_id NOT IN (SELECT id FROM gif_blobs)",
    )
    .fetch_all(&mut *conn)
    .await
    .map_err(err)?
    .iter()
    .filter_map(|r| r.try_get::<String, _>(0).ok())
    .filter(|id| gifcache::is_content_hash(id))
    .collect();
    progress.plan(Phase::Images, missing.len() as u64 * IMAGE_UNITS);

    for id in missing {
        // Lookup, read and base64 all touch the disk or burn CPU: do them on
        // the blocking pool and come back with the row to insert.
        let dirs = dirs.clone();
        let lookup_id = id.clone();
        let image =
            tauri::async_runtime::spawn_blocking(move || read_library_image(&dirs, &lookup_id))
                .await
                .map_err(err)?;
        progress.advance(IMAGE_UNITS);
        let Some(image) = image else { continue };
        sqlx::query(
            "INSERT OR IGNORE INTO gif_blobs (id, mime, data, poster, byte_len)
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(image.mime)
        .bind(image.data)
        .bind(image.poster)
        .bind(image.byte_len)
        .execute(&mut *conn)
        .await
        .map_err(err)?;
    }
    Ok(())
}

/// An image from the app library / cache, encoded the way `gif_blobs` stores it.
struct LibraryImage {
    mime: String,
    /// Base64 of the image file.
    data: String,
    /// Base64 of the separate poster frame, if the image has one.
    poster: Option<String>,
    byte_len: i64,
}

fn read_library_image(dirs: &GifDirs, id: &str) -> Option<LibraryImage> {
    let entry = [dirs.library.as_deref(), dirs.cache.as_deref()]
        .into_iter()
        .flatten()
        .find_map(|dir| gifcache::hit_on_disk(dir, id))?;
    let bytes = std::fs::read(&entry.path).ok()?;
    let poster = if entry.poster_path != entry.path {
        std::fs::read(&entry.poster_path)
            .ok()
            .map(|b| BASE64.encode(b))
    } else {
        None
    };
    Some(LibraryImage {
        mime: entry.mime,
        data: BASE64.encode(&bytes),
        poster,
        byte_len: bytes.len() as i64,
    })
}

/// Move every stored image out of the project into the app image library.
/// A blob is only deleted once its file is safely on disk.
async fn externalize_gifs(
    conn: &mut SqliteConnection,
    dirs: &GifDirs,
    progress: &Progress,
) -> Result<bool, String> {
    let Some(library) = dirs.library.as_deref() else {
        return Ok(false);
    };
    if !table_exists(conn, "gif_blobs").await {
        return Ok(false);
    }
    let ids: Vec<String> = sqlx::query("SELECT id FROM gif_blobs")
        .fetch_all(&mut *conn)
        .await
        .map_err(err)?
        .iter()
        .filter_map(|r| r.try_get::<String, _>(0).ok())
        .filter(|id| gifcache::is_content_hash(id))
        .collect();
    progress.plan(Phase::Images, ids.len() as u64 * IMAGE_UNITS);
    let mut removed = false;
    for id in ids {
        progress.advance(IMAGE_UNITS);
        let row = sqlx::query("SELECT mime, data, poster FROM gif_blobs WHERE id = ?")
            .bind(&id)
            .fetch_optional(&mut *conn)
            .await
            .map_err(err)?;
        let Some(row) = row else { continue };
        let mime: String = row.try_get(0).map_err(err)?;
        let data: String = row.try_get(1).map_err(err)?;
        let poster: Option<String> = row.try_get(2).map_err(err)?;
        // Base64 decode plus two file writes per image: blocking pool.
        let (dir, file_id) = (library.to_path_buf(), id.clone());
        let stored = tauri::async_runtime::spawn_blocking(move || {
            gifcache::store_files(&dir, &file_id, &mime, &data, poster.as_deref()).is_ok()
        })
        .await
        .map_err(err)?;
        if !stored {
            continue;
        }
        sqlx::query("DELETE FROM gif_blobs WHERE id = ?")
            .bind(&id)
            .execute(&mut *conn)
            .await
            .map_err(err)?;
        removed = true;
    }
    Ok(removed)
}

// ── Copy ──────────────────────────────────────────────────────────────────────

/// Copy a project to `dst` as a clean, compact, single-file database.
///
/// `VACUUM INTO` reads through SQLite, so changes still sitting in a `-wal`
/// file of a project written by an older build are included — a plain file
/// copy would silently drop them, and one taken while another program is
/// saving would capture half of that save. A source that cannot be read as a
/// database (damaged, or locked for longer than the timeout) is an error.
#[tauri::command]
pub async fn project_copy(src: String, dst: String) -> Result<(), String> {
    let _guard = PROJECT_LOCK.lock().await;
    copy_project(&src, &dst).await
}

/// The work of [`project_copy`], which takes the project lock around it.
///
/// Whatever is at `dst` is replaced, but only by a complete copy: on any
/// failure the old file is still there, though a journal beside it that
/// could be removed before the failure is gone. Missing parent folders of
/// `dst` are
/// created. Fails when `src` is not a file, cannot be read as a database, or
/// when a journal beside `dst` cannot be removed because another program
/// holds it.
pub(crate) async fn copy_project(src: &str, dst: &str) -> Result<(), String> {
    if !Path::new(src).is_file() {
        return Err(format!("Project not found: {src}"));
    }
    if let Some(parent) = Path::new(dst).parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(err)?;
        }
    }
    // Built beside the target and renamed over it at the end, so a copy that
    // fails (disk full, source unreadable) leaves whatever was at `dst` alone.
    remove_stale_temps(dst);
    let partial = format!("{dst}.partial-{}", std::process::id());
    if let Err(e) = build_copy(src, &partial, true).await {
        remove_with_sidecars(&partial);
        return Err(e);
    }
    // A journal or `-wal` beside the file being replaced belongs to its old
    // content. Left in place, SQLite would apply it to the new file the next
    // time that is opened and wreck it. So they go first, and if one cannot
    // be removed (held by another program) the old file stays as it is.
    recover_hot_journal(dst).await;
    for suffix in SIDECARS {
        let sidecar = format!("{dst}{suffix}");
        let _ = std::fs::remove_file(&sidecar);
        if Path::new(&sidecar).exists() {
            remove_with_sidecars(&partial);
            return Err(format!(
                "'{dst}' is in use by another program and cannot be replaced."
            ));
        }
    }
    if let Err(e) = std::fs::rename(&partial, dst) {
        remove_with_sidecars(&partial);
        return Err(err(e));
    }
    Ok(())
}

/// Temporary files of copies and restores are named after the process that
/// writes them. One left behind by a run that crashed would otherwise stay
/// forever. Anything recent is left alone: it may belong to a second instance
/// that is working right now.
fn remove_stale_temps(path: &str) {
    const STALE_AFTER: Duration = Duration::from_secs(60 * 60);
    let target = Path::new(path);
    let (Some(dir), Some(name)) = (target.parent(), target.file_name().and_then(|n| n.to_str()))
    else {
        return;
    };
    let dir = if dir.as_os_str().is_empty() {
        Path::new(".")
    } else {
        dir
    };
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let file_name = entry.file_name();
        let Some(rest) = file_name.to_str().and_then(|n| n.strip_prefix(name)) else {
            continue;
        };
        // `<marker><process id>`, or a journal SQLite kept next to such a file.
        // Nothing else: a file the user named similarly is not ours to delete.
        let temporary = [".partial-", ".restoring-"].iter().any(|marker| {
            rest.strip_prefix(marker).is_some_and(|tail| {
                let pid = SIDECARS
                    .iter()
                    .find_map(|sidecar| tail.strip_suffix(sidecar))
                    .unwrap_or(tail);
                !pid.is_empty() && pid.bytes().all(|b| b.is_ascii_digit())
            })
        });
        let stale = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|at| at.elapsed().ok())
            .is_some_and(|age| age > STALE_AFTER);
        if temporary && stale {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Write a clean single-file copy of the database `src` to `target` and flush
/// it to disk.
///
/// The source is opened read-only first so it stays byte-for-byte untouched.
/// With `may_open_for_writing`, a second attempt opens it for writing, which
/// lets SQLite fold a journal or `-wal` sidecar in before copying. There is
/// deliberately no fallback to copying bytes: see [`project_copy`].
async fn build_copy(src: &str, target: &str, may_open_for_writing: bool) -> Result<(), String> {
    let sql = format!("VACUUM INTO '{}'", target.replace('\'', "''"));
    let vacuum_into = |options: SqliteConnectOptions| {
        let sql = sql.clone();
        async move {
            let mut conn = options.connect().await?;
            let done = sqlx::query(AssertSqlSafe(sql)).execute(&mut conn).await;
            let _ = conn.close().await;
            done.map(drop)
        }
    };

    remove_with_sidecars(target);
    let mut outcome = vacuum_into(read_options(src)).await;
    if outcome.is_err() && may_open_for_writing {
        remove_with_sidecars(target);
        outcome = vacuum_into(write_options(src).create_if_missing(false)).await;
    }
    if let Err(e) = outcome {
        remove_with_sidecars(target);
        return Err(match classify(&e) {
            ProjectStatus::Locked => format!("'{src}' is in use by another program: {e}"),
            _ => format!("Cannot copy '{src}': {e}"),
        });
    }
    // The copy is about to be renamed over something. It has to be on disk
    // first, or a power cut could leave an empty file under the final name.
    std::fs::OpenOptions::new()
        .write(true)
        .open(target)
        .and_then(|file| file.sync_all())
        .map_err(|e| {
            remove_with_sidecars(target);
            err(e)
        })
}

// ── Restore from backup ───────────────────────────────────────────────────────

/// Result of a restore that went through: where the damaged file was kept,
/// and the stamp of the restored project now at the original path.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreReport {
    /// Where the damaged project was moved to. Empty when there was no file.
    pub damaged_path: String,
    pub stamp: Option<ProjectStamp>,
}

/// Replace a damaged project by its `.bak` copy.
#[tauri::command]
pub async fn project_restore_backup(path: String) -> Result<RestoreReport, String> {
    let _guard = PROJECT_LOCK.lock().await;
    restore_backup(&path).await
}

/// Put the backup in the project's place without destroying anything:
///
/// 1. Only a project that is damaged (or gone) is replaced. A healthy one,
///    or one that is merely locked, is refused: restoring would silently
///    take the user back to an older state.
/// 2. The restored file is built beside the project from a read-only view of
///    the backup, and checked. A backup that is damaged too stops here.
/// 3. The damaged project is set aside as `<path>.damaged-<time>`: the file
///    as a copy, its journal sidecars moved along, since they may be what a
///    repair needs and must not be applied to the restored file.
/// 4. The restored file is renamed over the project.
///
/// The project's own name holds a file at every moment, so a crash at any
/// point leaves either the damaged project or the restored one there. If
/// step 3 or 4 fails, what was moved goes back. The `.bak` file itself is
/// never written to.
pub(crate) async fn restore_backup(path: &str) -> Result<RestoreReport, String> {
    let backup = format!("{path}.bak");
    if !Path::new(&backup).is_file() {
        return Err(format!("No backup found for {path}"));
    }
    let state = inspect(path).await.status;
    if !matches!(state, ProjectStatus::Damaged | ProjectStatus::Missing) {
        return Err(format!(
            "The project file is not damaged, so its backup was not restored: {path}"
        ));
    }
    remove_stale_temps(path);
    let restored = format!("{path}.restoring-{}", std::process::id());
    if let Err(e) = build_copy(&backup, &restored, false).await {
        remove_with_sidecars(&restored);
        return Err(e);
    }
    let check = inspect(&restored).await;
    if check.status != ProjectStatus::Ok {
        remove_with_sidecars(&restored);
        return Err(format!(
            "The backup cannot be used either: {}",
            check.error.unwrap_or_else(|| "it holds no project".into())
        ));
    }

    let now_ms = std::time::SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let damaged = format!("{path}.damaged-{now_ms}");
    let has_damaged = Path::new(path).is_file();
    let mut moved: Vec<(String, String)> = Vec::new();
    let mut swap = || -> std::io::Result<()> {
        if has_damaged {
            std::fs::copy(path, &damaged)?;
            std::fs::OpenOptions::new()
                .write(true)
                .open(&damaged)?
                .sync_all()?;
        }
        // The sidecars must be gone before the restored file takes the name:
        // SQLite would apply a journal it finds next to it.
        for suffix in SIDECARS {
            let (from, to) = (format!("{path}{suffix}"), format!("{damaged}{suffix}"));
            if !Path::new(&from).exists() {
                continue;
            }
            if has_damaged {
                std::fs::rename(&from, &to)?;
                moved.push((from, to));
            } else {
                // Left over from a project file that no longer exists: it
                // describes nothing that could be kept.
                std::fs::remove_file(&from)?;
            }
        }
        std::fs::rename(&restored, path)
    };
    if let Err(reason) = swap() {
        let mut undone = true;
        for (from, to) in moved.iter().rev() {
            undone &= std::fs::rename(to, from).is_ok();
        }
        remove_with_sidecars(&restored);
        if undone {
            // The project is exactly as it was; the copy is not needed.
            let _ = std::fs::remove_file(&damaged);
            return Err(format!("Could not restore the backup: {reason}"));
        }
        return Err(format!(
            "Could not restore the backup: {reason}. Parts of the damaged project are now at {damaged}"
        ));
    }
    Ok(RestoreReport {
        damaged_path: if has_damaged { damaged } else { String::new() },
        stamp: stamp_of(path),
    })
}

// ── Embedded audio → files ────────────────────────────────────────────────────

/// One sound whose embedded audio is now a file on this machine: the sound's
/// id and the path of that file, which the frontend uses in place of the
/// missing original.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedSound {
    pub sound_id: String,
    pub path: String,
}

/// Write embedded audio back to disk for every sound whose file is missing on
/// this machine. Returns the new path per sound id. The project file is only
/// read.
///
/// `located` lists sounds (by id) the caller found somewhere else than the
/// path stored in the project, a moved folder for instance. They are left
/// out: the stored path being gone does not make them missing.
#[tauri::command]
pub async fn project_extract_media(
    app: AppHandle,
    path: String,
    project_id: String,
    located: Option<Vec<String>>,
) -> Result<Vec<ExtractedSound>, String> {
    let key: String = project_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(64)
        .collect();
    let key = if key.is_empty() {
        "project".to_string()
    } else {
        key
    };
    let dir = app
        .path()
        .app_data_dir()
        .map_err(err)?
        .join("project-media")
        .join(key);
    let located: HashSet<String> = located.unwrap_or_default().into_iter().collect();
    let _guard = PROJECT_LOCK.lock().await;
    extract_media(&path, &dir, &located).await
}

/// The work of [`project_extract_media`], which picks the folder and takes
/// the project lock around it.
///
/// Files go to `dir` as `<sound id>-<byte length>-<file name>`, the id reduced
/// to its ASCII letters and digits. One that is
/// already there with the right length is reused instead of written again.
/// Fails when the project cannot be opened or a file cannot be written; a
/// project without embedded audio gives an empty list.
pub(crate) async fn extract_media(
    path: &str,
    dir: &Path,
    located: &HashSet<String>,
) -> Result<Vec<ExtractedSound>, String> {
    let mut conn = connect_read(path).await?;
    let result = extract_with(&mut conn, dir, located).await;
    let _ = conn.close().await;
    result
}

/// Set a file's modification time (milliseconds since the Unix epoch). The
/// value comes out of a project file, which may have been written on another
/// machine or tampered with: one the platform cannot represent is an error,
/// not a panic.
fn set_mtime(path: &Path, mtime_ms: i64) -> std::io::Result<()> {
    let time = UNIX_EPOCH
        .checked_add(Duration::from_millis(mtime_ms.max(0) as u64))
        .ok_or_else(|| std::io::Error::other("modification time out of range"))?;
    std::fs::OpenOptions::new()
        .write(true)
        .open(path)?
        .set_modified(time)
}

/// One embedded sound whose original file is missing on this machine.
struct ExtractJob {
    id: String,
    /// Where the embedded copy lives (or will be written).
    target: PathBuf,
    /// Stamp of `target` when it is already on disk with the right length.
    on_disk: Option<(i64, i64)>,
    /// `src_size` / `src_mtime` recorded in the `media` row.
    stored: (Option<i64>, Option<i64>),
}

/// Write an embedded file next to its final name and rename it into place, so
/// an interrupted write never leaves a truncated sound behind.
fn write_extracted(dir: &Path, target: &Path, data: &[u8]) -> Result<Option<(i64, i64)>, String> {
    std::fs::create_dir_all(dir).map_err(err)?;
    let tmp = target.with_extension("partial");
    std::fs::write(&tmp, data).map_err(err)?;
    std::fs::rename(&tmp, target).map_err(err)?;
    Ok(file_stat(target))
}

async fn extract_with(
    conn: &mut SqliteConnection,
    dir: &Path,
    located: &HashSet<String>,
) -> Result<Vec<ExtractedSound>, String> {
    if !table_exists(conn, "media").await || !table_exists(conn, "sounds").await {
        return Ok(Vec::new());
    }
    let rows = sqlx::query(
        "SELECT s.path, m.sound_id, m.file_name, m.byte_len, m.src_size, m.src_mtime
         FROM media m JOIN sounds s ON s.sound_id = m.sound_id",
    )
    .fetch_all(&mut *conn)
    .await
    .map_err(err)?;

    let mut candidates = Vec::with_capacity(rows.len());
    for row in &rows {
        let sound_path: String = row.try_get(0).map_err(err)?;
        let id: String = row.try_get(1).map_err(err)?;
        let name: String = row.try_get(2).map_err(err)?;
        let len: i64 = row.try_get(3).map_err(err)?;
        let stored: (Option<i64>, Option<i64>) =
            (row.try_get(4).map_err(err)?, row.try_get(5).map_err(err)?);
        if located.contains(&id) {
            continue;
        }
        let safe_id: String = id.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
        let target = dir.join(format!("{safe_id}-{len}-{}", safe_file_name(&name)));
        candidates.push((
            sound_path,
            len,
            ExtractJob {
                id,
                target,
                on_disk: None,
                stored,
            },
        ));
    }
    drop(rows);

    // Every stat in one hop to the blocking pool: which sounds are missing
    // here, and which of those already have their extracted copy.
    let jobs: Vec<ExtractJob> = tauri::async_runtime::spawn_blocking(move || {
        candidates
            .into_iter()
            .filter(|(sound_path, _, _)| !Path::new(sound_path).is_file())
            .map(|(_, len, mut job)| {
                job.on_disk = file_stat(&job.target).filter(|(size, _)| *size == len);
                job
            })
            .collect()
    })
    .await
    .map_err(err)?;

    let mut out = Vec::with_capacity(jobs.len());
    let mut retime: Vec<(PathBuf, i64)> = Vec::new();
    for job in jobs {
        let stat = match job.on_disk {
            Some(stat) => Some(stat),
            None => {
                let data: Vec<u8> = sqlx::query("SELECT data FROM media WHERE sound_id = ?")
                    .bind(&job.id)
                    .fetch_one(&mut *conn)
                    .await
                    .map_err(err)?
                    .try_get(0)
                    .map_err(err)?;
                let (dir, target) = (dir.to_path_buf(), job.target.clone());
                tauri::async_runtime::spawn_blocking(move || write_extracted(&dir, &target, &data))
                    .await
                    .map_err(err)??
            }
        };
        // A save decides per sound whether to read its file back in by
        // comparing size and modification time with the stored copy. Giving
        // the extracted file the time recorded in the project makes the two
        // match, so the next save skips it. This used to be done the other way
        // round, by writing the new time into the project, which made opening
        // a project modify it.
        if let (Some((size, mtime)), (Some(stored_size), Some(stored_mtime))) = (stat, job.stored) {
            if size == stored_size && mtime != stored_mtime {
                retime.push((job.target.clone(), stored_mtime));
            }
        }
        out.push(ExtractedSound {
            sound_id: job.id,
            path: job.target.to_string_lossy().into_owned(),
        });
    }

    // Best effort: a file that keeps its own time only costs one re-read on
    // the next save, which then records the new time itself.
    if !retime.is_empty() {
        let _ = tauri::async_runtime::spawn_blocking(move || {
            for (target, mtime_ms) in retime {
                let _ = set_mtime(&target, mtime_ms);
            }
        })
        .await;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stmt(sql: &str, params: Vec<Value>) -> Statement {
        Statement {
            sql: sql.into(),
            params,
            tolerant: false,
        }
    }

    fn tolerant(sql: &str) -> Statement {
        Statement {
            sql: sql.into(),
            params: vec![],
            tolerant: true,
        }
    }

    /// A project with the test schema and one sound per name.
    async fn project_with_sounds(dir: &Path, names: &[&str]) -> String {
        let path = dir.join("p.sninja").to_string_lossy().into_owned();
        let none = GifDirs::default();
        commit(&path, &schema(), &CommitOptions::default(), &none)
            .await
            .unwrap();
        for name in names {
            add_sound(&path, name, &CommitOptions::default())
                .await
                .unwrap();
        }
        path
    }

    async fn add_sound(
        path: &str,
        name: &str,
        options: &CommitOptions,
    ) -> Result<CommitReport, String> {
        let insert = stmt(
            "INSERT INTO sounds (path, name) VALUES ($1, $2)",
            vec![format!("/{name}.wav").into(), name.into()],
        );
        commit(path, &[insert], options, &GifDirs::default()).await
    }

    /// Copy and promote in one step, as a save does when nothing interferes.
    fn backup_file(
        src: &Path,
        dst: &Path,
        chunked_min_bytes: u64,
        on_bytes: impl FnMut(u64),
    ) -> std::io::Result<()> {
        let partial = partial_backup_path(dst);
        copy_backup(src, &partial, chunked_min_bytes, on_bytes)?;
        promote_backup(&partial, dst)
    }

    #[test]
    fn leading_keyword_looks_past_comments() {
        assert_eq!(leading_keyword("  select 1"), "SELECT");
        assert_eq!(
            leading_keyword("-- note\n/* more */ PRAGMA journal_mode = WAL"),
            "PRAGMA"
        );
        assert_eq!(leading_keyword("/* unterminated"), "");
        assert!(is_read_statement("WITH t AS (SELECT 1) SELECT * FROM t"));
        assert!(is_read_statement("PRAGMA table_info(sounds)"));
        assert!(!is_read_statement("PRAGMA journal_mode = WAL"));
        assert!(!is_read_statement("DELETE FROM sounds"));
        assert!(is_save_statement("INSERT INTO sounds (path) VALUES ('a')"));
        assert!(!is_save_statement(
            "/* x */ attach database 'other.db' AS o"
        ));
    }

    #[tokio::test]
    async fn query_never_creates_or_modifies() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir
            .path()
            .join("nope.sninja")
            .to_string_lossy()
            .into_owned();
        assert!(query(&missing, "SELECT 1", &[]).await.is_err());
        assert!(!Path::new(&missing).exists());

        let path = project_with_sounds(dir.path(), &["a", "b"]).await;
        let before = std::fs::read(&path).unwrap();
        let rows = query(&path, "SELECT COUNT(*) AS n FROM sounds", &[])
            .await
            .unwrap();
        assert_eq!(rows[0]["n"], 2);
        // Anything but a read is refused before it reaches the file.
        assert!(query(&path, "DELETE FROM sounds", &[]).await.is_err());
        assert!(query(&path, "PRAGMA journal_mode = WAL", &[])
            .await
            .is_err());
        assert_eq!(std::fs::read(&path).unwrap(), before);
        // The column listing the schema upgrade relies on still works.
        let columns = query(&path, "PRAGMA table_info(sounds)", &[])
            .await
            .unwrap();
        assert!(columns.iter().any(|c| c["name"] == "sound_id"));
    }

    #[tokio::test]
    async fn inspect_classifies_damaged_locked_missing() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir
            .path()
            .join("nope.sninja")
            .to_string_lossy()
            .into_owned();
        assert_eq!(inspect(&missing).await.status, ProjectStatus::Missing);

        let garbage = dir.path().join("garbage.sninja");
        std::fs::write(&garbage, vec![7u8; 8192]).unwrap();
        assert_eq!(
            inspect(&garbage.to_string_lossy()).await.status,
            ProjectStatus::Damaged
        );

        let path = project_with_sounds(dir.path(), &["a", "b"]).await;
        let healthy = inspect(&path).await;
        assert_eq!(healthy.status, ProjectStatus::Ok);
        assert!(healthy.stamp.is_some());
        assert!(!healthy.journal_recovered);

        // Cut off in the middle, as an interrupted copy leaves it.
        let bytes = std::fs::read(&path).unwrap();
        let cut = dir.path().join("cut.sninja");
        std::fs::write(&cut, &bytes[..bytes.len() / 2 + 100]).unwrap();
        assert_eq!(
            inspect(&cut.to_string_lossy()).await.status,
            ProjectStatus::Damaged
        );

        // Held by another program: the file is fine and must not be reported
        // as damaged (that would offer to replace it by its backup).
        let mut other = connect_write(&path).await.unwrap();
        sqlx::query("BEGIN EXCLUSIVE")
            .execute(&mut other)
            .await
            .unwrap();
        let held = inspect(&path).await;
        sqlx::query("ROLLBACK").execute(&mut other).await.unwrap();
        let _ = other.close().await;
        assert_eq!(held.status, ProjectStatus::Locked);
        assert!(!held.ok);
    }

    /// A crash in the middle of a save leaves the file half-written next to a
    /// journal holding the old pages. Looking at the project rolls that back.
    #[tokio::test]
    async fn inspect_rolls_back_hot_journal() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let none = GifDirs::default();
        let mut statements = vec![stmt(
            "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)",
            vec![],
        )];
        for i in 0..2000 {
            statements.push(stmt(
                "INSERT INTO settings (key, value) VALUES ($1, $2)",
                vec![format!("key{i}").into(), "x".repeat(500).into()],
            ));
        }
        commit(&path, &statements, &CommitOptions::default(), &none)
            .await
            .unwrap();
        let committed = std::fs::read(&path).unwrap();

        // A save that got as far as writing pages into the file, then "crashed":
        // the file and its journal are copied away while the transaction is open.
        let mut writer = connect_write(&path).await.unwrap();
        sqlx::query("PRAGMA cache_size = 5")
            .execute(&mut writer)
            .await
            .unwrap();
        sqlx::query("BEGIN").execute(&mut writer).await.unwrap();
        sqlx::query("UPDATE settings SET value = 'half-written'")
            .execute(&mut writer)
            .await
            .unwrap();
        let crashed = dir
            .path()
            .join("crashed.sninja")
            .to_string_lossy()
            .into_owned();
        std::fs::copy(&path, &crashed).unwrap();
        std::fs::copy(format!("{path}-journal"), format!("{crashed}-journal")).unwrap();
        sqlx::query("ROLLBACK").execute(&mut writer).await.unwrap();
        let _ = writer.close().await;
        assert_ne!(
            std::fs::read(&crashed).unwrap(),
            committed,
            "nothing was spilled to the file"
        );

        let report = inspect(&crashed).await;

        assert!(report.journal_recovered);
        assert_eq!(report.status, ProjectStatus::Ok);
        let rows = query(
            &crashed,
            "SELECT COUNT(*) AS n FROM settings WHERE value = 'half-written'",
            &[],
        )
        .await
        .unwrap();
        assert_eq!(rows[0]["n"], 0);
        assert!(!std::fs::metadata(format!("{crashed}-journal")).is_ok_and(|m| m.len() > 0));
    }

    #[tokio::test]
    async fn commit_rejects_changed_stamp() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a"]).await;
        let opened = inspect(&path).await.stamp;
        assert!(opened.is_some());

        // A second instance saves in between.
        add_sound(&path, "other-instance", &CommitOptions::default())
            .await
            .unwrap();
        let on_disk = std::fs::read(&path).unwrap();

        let stale = CommitOptions {
            expected_stamp: opened,
            backup: true,
            ..Default::default()
        };
        let refused = add_sound(&path, "mine", &stale).await.unwrap_err();
        assert!(refused.starts_with(PROJECT_CHANGED), "{refused}");
        // Nothing was written: not the row, and no backup of the foreign state.
        assert_eq!(std::fs::read(&path).unwrap(), on_disk);
        assert!(!Path::new(&format!("{path}.bak")).exists());
        assert!(!Path::new(&format!("{path}.bak.partial")).exists());

        // With the current stamp the save goes through and hands back the next one.
        let current = CommitOptions {
            expected_stamp: inspect(&path).await.stamp,
            ..Default::default()
        };
        let report = add_sound(&path, "mine", &current).await.unwrap();
        assert_eq!(count(&path, "sounds").await, 3);
        let next = CommitOptions {
            expected_stamp: report.stamp,
            ..Default::default()
        };
        add_sound(&path, "mine-too", &next).await.unwrap();

        // A stamp for a file that has since vanished does not recreate it.
        let gone = dir
            .path()
            .join("gone.sninja")
            .to_string_lossy()
            .into_owned();
        let expecting = CommitOptions {
            expected_stamp: report.stamp,
            ..Default::default()
        };
        assert!(add_sound(&gone, "x", &expecting)
            .await
            .unwrap_err()
            .starts_with(PROJECT_CHANGED));
        assert!(!Path::new(&gone).exists());
    }

    #[tokio::test]
    async fn commit_refuses_statements_that_reach_outside_the_project() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a"]).await;
        let other = dir.path().join("other.db").to_string_lossy().into_owned();
        let none = GifDirs::default();
        for sql in [
            format!("ATTACH DATABASE '{other}' AS o"),
            "PRAGMA journal_mode = WAL".to_owned(),
            "-- tidy up\nVACUUM".to_owned(),
        ] {
            let batch = [stmt("DELETE FROM sounds", vec![]), stmt(&sql, vec![])];
            assert!(
                commit(&path, &batch, &CommitOptions::default(), &none)
                    .await
                    .is_err(),
                "{sql}"
            );
        }
        assert_eq!(count(&path, "sounds").await, 1);
        assert!(!Path::new(&other).exists());
    }

    #[tokio::test]
    async fn backup_reports_what_happened() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let none = GifDirs::default();
        let with_backup = CommitOptions {
            backup: true,
            ..Default::default()
        };

        let first = commit(&path, &schema(), &with_backup, &none).await.unwrap();
        assert_eq!(first.backup, BackupOutcome::SkippedNew);
        assert!(!first.backup_written);

        let second = add_sound(&path, "a", &with_backup).await.unwrap();
        assert_eq!(second.backup, BackupOutcome::Written);
        assert!(second.backup_written && second.backup_error.is_none());
        // The backup is the project as it was before this save.
        assert_eq!(count(&format!("{path}.bak"), "sounds").await, 0);

        let plain = add_sound(&path, "b", &CommitOptions::default())
            .await
            .unwrap();
        assert_eq!(plain.backup, BackupOutcome::NotRequested);
    }

    #[test]
    fn embed_skips_oversized_and_reports() {
        let dir = tempfile::tempdir().unwrap();
        let small = dir.path().join("small.wav");
        let large = dir.path().join("large.wav");
        std::fs::write(&small, vec![1u8; 100]).unwrap();
        std::fs::write(&large, vec![1u8; 5_000]).unwrap();
        let text = |p: &Path| p.to_string_lossy().into_owned();
        let sounds = vec![
            (text(&small), "small".to_owned()),
            (text(&large), "large".to_owned()),
            (text(&dir.path().join("gone.wav")), "gone".to_owned()),
        ];

        let plan = plan_embed(sounds, &HashMap::new(), 1_000);

        assert_eq!(
            plan.jobs.iter().map(|j| j.id.as_str()).collect::<Vec<_>>(),
            ["small"]
        );
        assert_eq!(plan.oversized, [text(&large)]);
        assert_eq!(plan.missing, [text(&dir.path().join("gone.wav"))]);
    }

    #[tokio::test]
    async fn copy_keeps_target_on_failure() {
        let dir = tempfile::tempdir().unwrap();
        let src = project_with_sounds(dir.path(), &["a", "b"]).await;
        let dst = dir
            .path()
            .join("copy.sninja")
            .to_string_lossy()
            .into_owned();
        std::fs::write(&dst, b"what was there before").unwrap();

        // Something occupies the name the copy is built under, so it cannot be written.
        let partial = format!("{dst}.partial-{}", std::process::id());
        std::fs::create_dir_all(Path::new(&partial).join("blocker")).unwrap();
        assert!(copy_project(&src, &dst).await.is_err());
        assert_eq!(std::fs::read(&dst).unwrap(), b"what was there before");

        std::fs::remove_dir_all(&partial).unwrap();
        copy_project(&src, &dst).await.unwrap();
        assert_eq!(count(&dst, "sounds").await, 2);
        assert!(!Path::new(&partial).exists());
    }

    #[tokio::test]
    async fn restore_keeps_damaged_and_sidecars_and_bak_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a"]).await;
        let with_backup = CommitOptions {
            backup: true,
            ..Default::default()
        };
        add_sound(&path, "b", &with_backup).await.unwrap();
        let backup = format!("{path}.bak");
        let backup_bytes = std::fs::read(&backup).unwrap();

        // The project gets damaged, with a journal lying next to it.
        std::fs::write(&path, vec![9u8; 6000]).unwrap();
        std::fs::write(format!("{path}-journal"), b"").unwrap();
        assert_eq!(inspect(&path).await.status, ProjectStatus::Damaged);

        let report = restore_backup(&path).await.unwrap();

        // The project is the backup's content: one sound, from before "b".
        assert_eq!(inspect(&path).await.status, ProjectStatus::Ok);
        assert_eq!(count(&path, "sounds").await, 1);
        assert!(report.stamp.is_some());
        // The damaged file was set aside, not deleted, sidecar included.
        assert_eq!(
            std::fs::read(&report.damaged_path).unwrap(),
            vec![9u8; 6000]
        );
        assert!(Path::new(&format!("{}-journal", report.damaged_path)).exists());
        // The backup itself was only read.
        assert_eq!(std::fs::read(&backup).unwrap(), backup_bytes);
        assert!(!Path::new(&format!("{path}.restoring-{}", std::process::id())).exists());
    }

    #[tokio::test]
    async fn restore_with_a_damaged_backup_changes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a"]).await;
        let project_bytes = std::fs::read(&path).unwrap();
        let backup = format!("{path}.bak");
        std::fs::write(&backup, vec![3u8; 5000]).unwrap();

        assert!(restore_backup(&path).await.is_err());

        assert_eq!(std::fs::read(&path).unwrap(), project_bytes);
        assert_eq!(std::fs::read(&backup).unwrap(), vec![3u8; 5000]);
        let leftovers: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|name| name.contains("restoring") || name.contains("damaged"))
            .collect();
        assert!(leftovers.is_empty(), "{leftovers:?}");

        std::fs::remove_file(&backup).unwrap();
        assert!(restore_backup(&path)
            .await
            .unwrap_err()
            .contains("No backup"));
    }

    fn schema() -> Vec<Statement> {
        vec![
            stmt("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)", vec![]),
            stmt(
                "CREATE TABLE IF NOT EXISTS sounds (path TEXT PRIMARY KEY, name TEXT, sound_id TEXT, gif_id TEXT)",
                vec![],
            ),
            stmt("CREATE TABLE IF NOT EXISTS tabs (name TEXT PRIMARY KEY)", vec![]),
        ]
    }

    async fn count(path: &str, table: &str) -> i64 {
        let mut conn = connect_write(path).await.unwrap();
        let n = sqlx::query(AssertSqlSafe(format!("SELECT COUNT(*) FROM {table}")))
            .fetch_one(&mut conn)
            .await
            .unwrap()
            .try_get(0)
            .unwrap();
        let _ = conn.close().await;
        n
    }

    #[tokio::test]
    async fn commit_rolls_back_everything_when_one_statement_fails() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let none = GifDirs::default();
        commit(&path, &schema(), &CommitOptions::default(), &none)
            .await
            .unwrap();
        commit(
            &path,
            &[stmt(
                "INSERT INTO sounds (path, name) VALUES ($1, $2)",
                vec!["/a.wav".into(), "A".into()],
            )],
            &CommitOptions::default(),
            &none,
        )
        .await
        .unwrap();

        let failed = commit(
            &path,
            &[
                stmt("DELETE FROM sounds", vec![]),
                stmt("INSERT INTO no_such_table (x) VALUES (1)", vec![]),
            ],
            &CommitOptions::default(),
            &none,
        )
        .await;
        assert!(failed.is_err());
        assert_eq!(count(&path, "sounds").await, 1);
    }

    #[tokio::test]
    async fn tolerant_statement_does_not_abort_the_transaction() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let none = GifDirs::default();
        commit(&path, &schema(), &CommitOptions::default(), &none)
            .await
            .unwrap();
        commit(
            &path,
            &[
                tolerant("ALTER TABLE sounds ADD COLUMN name TEXT"),
                stmt("INSERT INTO tabs (name) VALUES ($1)", vec!["Lolli".into()]),
            ],
            &CommitOptions::default(),
            &none,
        )
        .await
        .unwrap();
        assert_eq!(count(&path, "tabs").await, 1);
    }

    #[tokio::test]
    async fn inspect_reports_new_legacy_and_versioned_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let fresh = inspect(&path).await;
        assert!(fresh.ok && fresh.is_new && !fresh.exists);

        let none = GifDirs::default();
        commit(&path, &schema(), &CommitOptions::default(), &none)
            .await
            .unwrap();
        let legacy = inspect(&path).await;
        assert!(legacy.ok && !legacy.is_new);
        assert_eq!(legacy.format_version, None);

        commit(
            &path,
            &[stmt(
                "INSERT INTO settings (key, value) VALUES ('formatVersion', $1)",
                vec!["2".into()],
            )],
            &CommitOptions::default(),
            &none,
        )
        .await
        .unwrap();
        assert_eq!(inspect(&path).await.format_version, Some(2));
        assert!(!inspect(&path).await.folder_sync);

        commit(
            &path,
            &[
                stmt(
                    "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)",
                    vec![],
                ),
                stmt(
                    "INSERT INTO meta (key, value) VALUES ('folderSync', '1')",
                    vec![],
                ),
            ],
            &CommitOptions::default(),
            &none,
        )
        .await
        .unwrap();
        assert!(inspect(&path).await.folder_sync);
    }

    #[tokio::test]
    async fn inspect_flags_a_file_that_is_not_a_database() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("broken.sninja");
        std::fs::write(&path, vec![7u8; 4096]).unwrap();
        let report = inspect(&path.to_string_lossy()).await;
        assert!(!report.ok);
        assert!(report.error.is_some());
    }

    #[tokio::test]
    async fn embedded_audio_round_trips_to_another_location() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let audio = dir.path().join("kick.wav");
        std::fs::write(&audio, b"RIFFdata").unwrap();
        let none = GifDirs::default();
        commit(&path, &schema(), &CommitOptions::default(), &none)
            .await
            .unwrap();

        let embed = CommitOptions {
            embed_audio: Some(true),
            ..Default::default()
        };
        let report = commit(
            &path,
            &[stmt(
                "INSERT INTO sounds (path, name, sound_id) VALUES ($1, $2, $3)",
                vec![
                    audio.to_string_lossy().into_owned().into(),
                    "Kick".into(),
                    "abcd1234".into(),
                ],
            )],
            &embed,
            &none,
        )
        .await
        .unwrap();
        assert_eq!(report.embedded_audio, 1);

        // Unchanged file: the second save only stats it.
        let again = commit(&path, &[], &embed, &none).await.unwrap();
        assert_eq!(again.embedded_audio, 0);

        // "Other machine": the original file is gone.
        std::fs::remove_file(&audio).unwrap();
        let out = dir.path().join("extracted");
        let extracted = extract_media(&path, &out, &HashSet::new()).await.unwrap();
        assert_eq!(extracted.len(), 1);
        assert_eq!(extracted[0].sound_id, "abcd1234");
        assert_eq!(std::fs::read(&extracted[0].path).unwrap(), b"RIFFdata");

        // Missing file keeps its stored copy and is not reported missing.
        let keep = commit(&path, &[], &embed, &none).await.unwrap();
        assert!(keep.missing_audio.is_empty());
        assert_eq!(count(&path, "media").await, 1);

        let drop = CommitOptions {
            embed_audio: Some(false),
            ..Default::default()
        };
        commit(&path, &[], &drop, &none).await.unwrap();
        assert_eq!(count(&path, "media").await, 0);
    }

    #[tokio::test]
    async fn gifs_move_to_the_library_and_back() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let dirs = GifDirs {
            library: Some(dir.path().join("lib")),
            cache: None,
        };
        let mut setup = schema();
        setup.push(stmt(
            "CREATE TABLE gif_blobs (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data TEXT NOT NULL, poster TEXT, byte_len INTEGER)",
            vec![],
        ));
        setup.push(stmt(
            "INSERT INTO gif_blobs (id, mime, data, poster, byte_len) VALUES ('abc123', 'image/gif', $1, NULL, 6)",
            vec![BASE64.encode(b"GIF89a").into()],
        ));
        setup.push(stmt(
            "INSERT INTO sounds (path, name, sound_id, gif_id) VALUES ('/a.wav', 'A', 'aaaaaaaa', 'abc123')",
            vec![],
        ));
        commit(&path, &setup, &CommitOptions::default(), &dirs)
            .await
            .unwrap();

        let out = CommitOptions {
            embed_gifs: Some(false),
            ..Default::default()
        };
        commit(&path, &[], &out, &dirs).await.unwrap();
        assert_eq!(count(&path, "gif_blobs").await, 0);
        assert!(dir.path().join("lib").join("abc123.gif").is_file());

        let back = CommitOptions {
            embed_gifs: Some(true),
            ..Default::default()
        };
        commit(&path, &[], &back, &dirs).await.unwrap();
        assert_eq!(count(&path, "gif_blobs").await, 1);
    }

    #[tokio::test]
    async fn copy_project_produces_an_independent_file() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.sninja").to_string_lossy().into_owned();
        let dst = dir
            .path()
            .join("sub")
            .join("b's copy.sninja")
            .to_string_lossy()
            .into_owned();
        let none = GifDirs::default();
        let mut setup = schema();
        setup.push(stmt("INSERT INTO tabs (name) VALUES ('Lolli')", vec![]));
        commit(&src, &setup, &CommitOptions::default(), &none)
            .await
            .unwrap();
        copy_project(&src, &dst).await.unwrap();
        assert_eq!(count(&dst, "tabs").await, 1);
        // Overwriting an existing destination works too.
        copy_project(&src, &dst).await.unwrap();
        assert_eq!(count(&dst, "tabs").await, 1);
    }

    #[tokio::test]
    async fn query_returns_rows_as_typed_json() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let none = GifDirs::default();
        commit(
            &path,
            &[
                stmt(
                    "CREATE TABLE t (i INTEGER, r REAL, s TEXT, n TEXT, b INTEGER)",
                    vec![],
                ),
                stmt(
                    "INSERT INTO t (i, r, s, n, b) VALUES ($1, $2, $3, $4, $5)",
                    vec![7.into(), 2.5.into(), "x".into(), Value::Null, true.into()],
                ),
            ],
            &CommitOptions::default(),
            &none,
        )
        .await
        .unwrap();
        let rows = query(
            &path,
            "SELECT i, r, s, n, b, COUNT(*) AS c FROM t WHERE s = $1",
            &["x".into()],
        )
        .await
        .unwrap();
        assert_eq!(
            Value::Object(rows[0].clone()),
            serde_json::json!({ "i": 7, "r": 2.5, "s": "x", "n": null, "b": 1, "c": 1 })
        );
        let info = query(&path, "PRAGMA table_info(t)", &[]).await.unwrap();
        assert_eq!(info.len(), 5);
        assert_eq!(info[0]["name"], "i");
    }

    #[tokio::test]
    async fn backup_taken_after_wal_fold() {
        let dir = tempfile::tempdir().unwrap();
        // A project as an older build left it when it was killed: WAL journal,
        // the changes still in the sidecar. Closing the connection would merge
        // the sidecar, so the pair is copied while the connection is open.
        let live = dir
            .path()
            .join("live.sninja")
            .to_string_lossy()
            .into_owned();
        let mut old = SqliteConnectOptions::new()
            .filename(&live)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .connect()
            .await
            .unwrap();
        sqlx::query("PRAGMA wal_autocheckpoint = 0")
            .execute(&mut old)
            .await
            .unwrap();
        sqlx::query("CREATE TABLE tabs (name TEXT PRIMARY KEY)")
            .execute(&mut old)
            .await
            .unwrap();
        sqlx::query("INSERT INTO tabs (name) VALUES ('Lolli')")
            .execute(&mut old)
            .await
            .unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        std::fs::copy(&live, &path).unwrap();
        std::fs::copy(format!("{live}-wal"), format!("{path}-wal")).unwrap();
        let _ = old.close().await;
        assert!(std::fs::metadata(format!("{path}-wal")).is_ok_and(|m| m.len() > 0));

        // Reading sees what is parked in the sidecar, and leaves the file as it is.
        let rows = query(&path, "SELECT COUNT(*) AS n FROM tabs", &[])
            .await
            .unwrap();
        assert_eq!(rows[0]["n"], 1);
        assert_eq!(
            inspect(&path).await.stamp,
            None,
            "a WAL file has no usable stamp"
        );

        // The first save folds the sidecar in. Its backup is taken after that,
        // so it holds the row that only existed in the sidecar.
        let with_backup = CommitOptions {
            backup: true,
            ..Default::default()
        };
        let insert = stmt("INSERT INTO tabs (name) VALUES ('Second')", vec![]);
        let report = commit(&path, &[insert], &with_backup, &GifDirs::default())
            .await
            .unwrap();
        assert_eq!(report.backup, BackupOutcome::Written);
        assert!(report.stamp.is_some());
        assert!(!std::fs::metadata(format!("{path}-wal")).is_ok_and(|m| m.len() > 0));
        assert_eq!(count(&path, "tabs").await, 2);
        assert_eq!(count(&format!("{path}.bak"), "tabs").await, 1);
    }

    /// Collects every progress event of a save.
    fn recording_progress(path: &str) -> (Progress, Arc<std::sync::Mutex<Vec<SaveProgress>>>) {
        let events = Arc::new(std::sync::Mutex::new(Vec::new()));
        let sink = Arc::clone(&events);
        let progress = Progress::new(path, move |update| sink.lock().unwrap().push(update));
        (progress, events)
    }

    #[tokio::test]
    async fn commit_with_reports_monotonic_percent_ending_at_100() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let none = GifDirs::default();
        commit(&path, &schema(), &CommitOptions::default(), &none)
            .await
            .unwrap();

        let mut statements = Vec::new();
        for i in 0..40 {
            let audio = dir.path().join(format!("s{i}.wav"));
            std::fs::write(&audio, vec![i as u8; 20_000]).unwrap();
            statements.push(stmt(
                "INSERT INTO sounds (path, name, sound_id) VALUES ($1, $2, $3)",
                vec![
                    audio.to_string_lossy().into_owned().into(),
                    format!("S{i}").into(),
                    format!("id{i:04}").into(),
                ],
            ));
        }
        let options = CommitOptions {
            embed_audio: Some(true),
            embed_gifs: Some(true),
            backup: true,
            progress: true,
            ..Default::default()
        };
        let (progress, events) = recording_progress(&path);
        let report = commit_with(&path, &statements, &options, &none, &progress)
            .await
            .unwrap();
        assert_eq!(report.embedded_audio, 40);
        assert!(report.backup_written);

        let events = events.lock().unwrap();
        let phases: Vec<&str> = events.iter().map(|e| e.phase).collect();
        // Each phase announces itself, in order, however fast it is.
        let mut order = phases.clone();
        order.dedup();
        assert_eq!(order, ["backup", "board", "audio", "images", "finalizing"]);
        for pair in events.windows(2) {
            assert!(pair[1].percent >= pair[0].percent, "{events:?}");
        }
        for event in events.iter() {
            assert_eq!(event.path, path);
            assert!(event.done <= event.total, "{event:?}");
            assert!(event.percent <= 100);
        }
        let last = events.last().unwrap();
        assert_eq!((last.phase, last.percent), ("finalizing", 100));
        assert_eq!(last.done, last.total);
        // 100 is reported exactly once, by the final event.
        assert_eq!(events.iter().filter(|e| e.percent == 100).count(), 1);
        // The new sounds were counted before the first event went out.
        assert!(events[0].total >= 40 * 20_000, "{:?}", events[0]);
    }

    #[tokio::test]
    async fn commit_with_does_not_report_100_when_the_save_fails() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let (progress, events) = recording_progress(&path);
        let options = CommitOptions {
            progress: true,
            ..Default::default()
        };
        let failed = commit_with(
            &path,
            &[stmt("INSERT INTO no_such_table (x) VALUES (1)", vec![])],
            &options,
            &GifDirs::default(),
            &progress,
        )
        .await;
        assert!(failed.is_err());
        assert!(events.lock().unwrap().iter().all(|e| e.percent < 100));
    }

    #[tokio::test]
    async fn commit_without_progress_emits_no_events() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let none = Progress::none();
        assert!(!none.enabled());
        commit_with(
            &path,
            &schema(),
            &CommitOptions::default(),
            &GifDirs::default(),
            &none,
        )
        .await
        .unwrap();
        // The options default keeps reporting off for existing callers.
        let parsed: CommitOptions = serde_json::from_str(r#"{"backup":true}"#).unwrap();
        assert!(!parsed.progress);
    }

    #[test]
    fn save_progress_serialises_with_the_contract_field_names() {
        let (progress, events) = recording_progress("/boards/a.sninja");
        progress.plan(Phase::Audio, 200);
        progress.begin(Phase::Audio);
        let json = serde_json::to_value(&events.lock().unwrap()[0]).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "path": "/boards/a.sninja", "phase": "audio", "done": 0, "total": 200, "percent": 0
            })
        );
    }

    #[test]
    fn progress_never_reports_a_lower_percent_when_the_total_grows() {
        let (progress, events) = recording_progress("p");
        progress.plan(Phase::Board, 100);
        progress.begin(Phase::Board);
        progress
            .state
            .as_ref()
            .unwrap()
            .done
            .store(90, Ordering::Relaxed);
        progress.begin(Phase::Audio);
        // The audio phase finds far more work than the estimate assumed.
        progress.plan(Phase::Audio, 1_000);
        progress.begin(Phase::Audio);
        progress.finish();
        let percents: Vec<u32> = events.lock().unwrap().iter().map(|e| e.percent).collect();
        assert_eq!(percents, [0, 89, 89, 100]);
    }

    #[test]
    fn backup_file_copies_large_files_in_chunks_byte_for_byte() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("p.sninja");
        let dst = dir.path().join("p.sninja.bak");
        // Larger than two chunks and not a multiple of the chunk size.
        let data: Vec<u8> = (0..2 * BACKUP_CHUNK_BYTES + 12_345)
            .map(|i| (i % 251) as u8)
            .collect();
        std::fs::write(&src, &data).unwrap();
        std::fs::write(&dst, b"previous backup").unwrap();

        let mut reported = Vec::new();
        // Threshold lowered so this file takes the chunked path.
        backup_file(&src, &dst, 1024, |bytes| reported.push(bytes)).unwrap();
        assert_eq!(std::fs::read(&dst).unwrap(), data);
        assert_eq!(reported.len(), 3);
        assert_eq!(reported.iter().sum::<u64>(), data.len() as u64);
        assert!(!dir.path().join("p.sninja.bak.partial").exists());
    }

    #[test]
    fn backup_file_copies_small_files_in_one_step() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("p.sninja");
        let dst = dir.path().join("p.sninja.bak");
        std::fs::write(&src, b"small project").unwrap();
        let mut reported = Vec::new();
        backup_file(&src, &dst, BACKUP_CHUNKED_MIN_BYTES, |bytes| {
            reported.push(bytes)
        })
        .unwrap();
        assert_eq!(std::fs::read(&dst).unwrap(), b"small project");
        assert_eq!(reported, [13]);
    }

    #[test]
    fn backup_file_keeps_the_previous_backup_when_the_copy_fails() {
        let dir = tempfile::tempdir().unwrap();
        let dst = dir.path().join("p.sninja.bak");
        std::fs::write(&dst, b"previous backup").unwrap();
        let missing = dir.path().join("gone.sninja");
        assert!(backup_file(&missing, &dst, 1024, |_| {}).is_err());
        assert_eq!(std::fs::read(&dst).unwrap(), b"previous backup");
        assert!(!dir.path().join("p.sninja.bak.partial").exists());
    }

    #[tokio::test]
    async fn extract_is_read_only() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let none = GifDirs::default();
        commit(&path, &schema(), &CommitOptions::default(), &none)
            .await
            .unwrap();
        let mut statements = Vec::new();
        for name in ["kick", "snare"] {
            let audio = dir.path().join(format!("{name}.wav"));
            std::fs::write(&audio, format!("RIFF{name}")).unwrap();
            statements.push(stmt(
                "INSERT INTO sounds (path, name, sound_id) VALUES ($1, $2, $3)",
                vec![
                    audio.to_string_lossy().into_owned().into(),
                    name.into(),
                    format!("id{name}").into(),
                ],
            ));
        }
        let embed = CommitOptions {
            embed_audio: Some(true),
            ..Default::default()
        };
        commit(&path, &statements, &embed, &none).await.unwrap();
        // "Other machine": the original files are gone.
        for name in ["kick", "snare"] {
            std::fs::remove_file(dir.path().join(format!("{name}.wav"))).unwrap();
        }

        let project_bytes = std::fs::read(&path).unwrap();

        let out = dir.path().join("extracted");
        let first = extract_media(&path, &out, &HashSet::new()).await.unwrap();
        assert_eq!(first.len(), 2);
        assert!(first.iter().all(|s| Path::new(&s.path).is_file()));

        // A deleted extracted file is written again.
        std::fs::remove_file(&first[0].path).unwrap();
        let second = extract_media(&path, &out, &HashSet::new()).await.unwrap();
        assert_eq!(second.len(), 2);
        assert!(Path::new(&second[0].path).is_file());

        // Unpacking never changed the project itself.
        assert_eq!(std::fs::read(&path).unwrap(), project_bytes);

        // The sounds now point at the extracted copies. Those carry the time
        // recorded for the embedded audio, so the next save sees them as
        // already stored and reads none of them back in.
        let relink: Vec<Statement> = second
            .iter()
            .map(|s| {
                stmt(
                    "UPDATE sounds SET path = $1 WHERE sound_id = $2",
                    vec![s.path.clone().into(), s.sound_id.clone().into()],
                )
            })
            .collect();
        let report = commit(&path, &relink, &embed, &none).await.unwrap();
        assert_eq!(report.embedded_audio, 0);
        assert!(report.missing_audio.is_empty());
    }

    #[test]
    fn base_name_handles_both_separators() {
        assert_eq!(base_name("C:\\board\\Lolli\\kick.wav"), "kick.wav");
        assert_eq!(base_name("/home/deck/board/kick.wav"), "kick.wav");
        assert_eq!(safe_file_name("a:b*c?.wav"), "a_b_c_.wav");
    }

    // ── Regressions found by adversarial testing ─────────────────────────────

    async fn quick_check(path: &str) -> String {
        let mut conn = read_options(path).connect().await.unwrap();
        let verdict = sqlx::query("PRAGMA quick_check")
            .fetch_one(&mut conn)
            .await
            .map(|row| row.get::<String, _>(0))
            .unwrap_or_else(|e| e.to_string());
        let _ = conn.close().await;
        verdict
    }

    /// A project with a `junk` table spanning many pages.
    async fn big_project(dir: &Path, rows: usize) -> String {
        let path = project_with_sounds(dir, &["a"]).await;
        let fill = [
            stmt("CREATE TABLE junk (id INTEGER PRIMARY KEY, tag TEXT, data BLOB)", vec![]),
            stmt(
                &format!(
                    "WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM c WHERE i < {rows})
                     INSERT INTO junk (id, tag, data) SELECT i, 'committed', randomblob(2000) FROM c"
                ),
                vec![],
            ),
        ];
        commit(&path, &fill, &CommitOptions::default(), &GifDirs::default())
            .await
            .unwrap();
        path
    }

    fn expecting(stamp: Option<ProjectStamp>) -> CommitOptions {
        CommitOptions {
            expected_stamp: stamp,
            ..Default::default()
        }
    }

    #[tokio::test]
    async fn commit_reports_the_stamp_the_file_then_has() {
        let dir = tempfile::tempdir().unwrap();
        // The very first save creates the file.
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let first = commit(
            &path,
            &schema(),
            &CommitOptions::default(),
            &GifDirs::default(),
        )
        .await
        .unwrap();
        assert_eq!(first.stamp, stamp_of(&path));
        assert_ne!(first.stamp.unwrap().save_id, 0);

        // Every later save can be chained on the stamp of the one before.
        let mut stamp = first.stamp;
        for (i, backup) in [false, true, false].into_iter().enumerate() {
            let options = CommitOptions {
                expected_stamp: stamp,
                backup,
                ..Default::default()
            };
            let report = add_sound(&path, &format!("s{i}"), &options).await.unwrap();
            assert_eq!(report.stamp, stamp_of(&path), "save {i}");
            assert_ne!(report.stamp.unwrap().save_id, stamp.unwrap().save_id);
            stamp = report.stamp;
        }

        // A save that shrinks the file afterwards reports the shrunk file.
        let audio = dir.path().join("kick.wav");
        std::fs::write(&audio, vec![7u8; 300_000]).unwrap();
        let embed = CommitOptions {
            expected_stamp: stamp,
            embed_audio: Some(true),
            ..Default::default()
        };
        let add = stmt(
            "INSERT INTO sounds (path, name, sound_id) VALUES ($1, 'kick', 'kick0001')",
            vec![audio.to_string_lossy().into_owned().into()],
        );
        let stored = commit(&path, &[add], &embed, &GifDirs::default())
            .await
            .unwrap();
        assert_eq!(stored.embedded_audio, 1);
        let drop_audio = CommitOptions {
            expected_stamp: stored.stamp,
            embed_audio: Some(false),
            ..Default::default()
        };
        let shrunk = commit(&path, &[], &drop_audio, &GifDirs::default())
            .await
            .unwrap();
        assert_eq!(shrunk.stamp, stamp_of(&path));
        assert!(shrunk.stamp.unwrap().size < stored.stamp.unwrap().size);
        add_sound(&path, "after", &expecting(shrunk.stamp))
            .await
            .unwrap();
    }

    /// Two copies of one project, each saved once. Size and SQLite's change
    /// counter are the same on both, so only the save id tells them apart.
    #[tokio::test]
    async fn stamp_tells_diverged_copies_apart() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a"]).await;
        let other = dir
            .path()
            .join("other.sninja")
            .to_string_lossy()
            .into_owned();
        std::fs::copy(&path, &other).unwrap();
        let opened = inspect(&path).await.stamp;

        let mine = add_sound(&path, "mine1", &expecting(opened)).await.unwrap();
        add_sound(&other, "them1", &CommitOptions::default())
            .await
            .unwrap();
        // A sync tool replaces this machine's file with the other machine's.
        std::fs::copy(&other, &path).unwrap();
        let (kept, synced) = (mine.stamp.unwrap(), stamp_of(&path).unwrap());
        assert_eq!(
            (kept.size, kept.change_counter),
            (synced.size, synced.change_counter)
        );

        let refused = add_sound(&path, "mine2", &expecting(mine.stamp))
            .await
            .unwrap_err();
        assert!(refused.starts_with(PROJECT_CHANGED), "{refused}");
        let names = query(&path, "SELECT name FROM sounds ORDER BY name", &[])
            .await
            .unwrap();
        assert_eq!(names.len(), 2);
        assert_eq!(names[1]["name"], "them1");
    }

    /// Another program commits while this save is still waiting for the file.
    /// The stamp has to be compared once the write lock is held, not before.
    #[tokio::test(flavor = "multi_thread")]
    async fn stamp_is_checked_under_the_write_lock() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a"]).await;
        let opened = inspect(&path).await.stamp;

        let mut other = connect_write(&path).await.unwrap();
        sqlx::query("BEGIN EXCLUSIVE")
            .execute(&mut other)
            .await
            .unwrap();
        sqlx::query("INSERT INTO sounds (path, name) VALUES ('/foreign.wav', 'foreign')")
            .execute(&mut other)
            .await
            .unwrap();

        let target = path.clone();
        let save =
            tokio::spawn(async move { add_sound(&target, "mine", &expecting(opened)).await });
        tokio::time::sleep(Duration::from_millis(800)).await;
        sqlx::query("COMMIT").execute(&mut other).await.unwrap();
        let _ = other.close().await;

        let refused = save.await.unwrap().unwrap_err();
        assert!(refused.starts_with(PROJECT_CHANGED), "{refused}");
        let names = query(&path, "SELECT name FROM sounds ORDER BY name", &[])
            .await
            .unwrap();
        assert_eq!(names.len(), 2);
        assert_eq!(names[1]["name"], "foreign");
    }

    #[test]
    fn a_second_statement_is_found_outside_literals_only() {
        for single in [
            "INSERT INTO t (x) VALUES ('a;b')",
            "INSERT INTO t (x) VALUES ('it''s; fine')",
            "UPDATE t SET \"odd;name\" = 1",
            "DELETE FROM t;",
            "DELETE FROM t ; -- done\n  /* really; */ ",
            "INSERT INTO t (x) VALUES ('ü;é')",
            "SELECT [a;b] FROM t",
        ] {
            assert!(!has_second_statement(single), "{single}");
        }
        for batch in [
            "DELETE FROM t; DELETE FROM u",
            "SELECT 1;PRAGMA writable_schema = ON",
            "INSERT INTO t (x) VALUES ('a'); -- note\nCOMMIT",
            "/* c */ ; ATTACH 'x' AS y",
        ] {
            assert!(has_second_statement(batch), "{batch}");
        }
    }

    #[tokio::test]
    async fn commit_refuses_batches_and_transaction_control() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a", "b"]).await;
        let outside = dir.path().join("outside.db").to_string_lossy().into_owned();
        let none = GifDirs::default();
        let attach = format!(
            "COMMIT; ATTACH DATABASE '{outside}' AS o; CREATE TABLE o.t (x); DETACH DATABASE o; BEGIN"
        );
        for refused in [
            "COMMIT",
            "END",
            "ROLLBACK",
            "SAVEPOINT s",
            "RELEASE s",
            "BEGIN",
            "SELECT 1; PRAGMA writable_schema = ON",
            "COMMIT; PRAGMA journal_mode = WAL; BEGIN",
            "; DELETE FROM sounds",
            "",
            attach.as_str(),
        ] {
            let batch = [stmt("DELETE FROM sounds", vec![]), stmt(refused, vec![])];
            let result = commit(&path, &batch, &CommitOptions::default(), &none).await;
            assert!(result.is_err(), "{refused}");
            assert_eq!(count(&path, "sounds").await, 2, "{refused}");
        }
        assert!(!Path::new(&outside).exists());
        assert!(stamp_of(&path).is_some(), "still a single-file journal");
        assert_eq!(inspect(&path).await.status, ProjectStatus::Ok);

        // What a save really sends still goes through.
        let fine = [
            stmt(
                "  -- note\n INSERT INTO sounds (path, name) VALUES ('/c;d.wav', 'c;d')",
                vec![],
            ),
            stmt("ALTER TABLE sounds ADD COLUMN extra TEXT;", vec![]),
        ];
        commit(&path, &fine, &CommitOptions::default(), &none)
            .await
            .unwrap();
        assert_eq!(count(&path, "sounds").await, 3);

        // Queries: one read at a time, and only the one PRAGMA.
        for refused in [
            "SELECT 1; SELECT 2",
            "PRAGMA journal_mode = WAL -- table_info",
            "PRAGMA user_version",
        ] {
            assert!(query(&path, refused, &[]).await.is_err(), "{refused}");
        }
        assert!(!query(&path, " PRAGMA  table_info (sounds)", &[])
            .await
            .unwrap()
            .is_empty());
    }

    #[tokio::test]
    async fn query_lists_tables_and_columns_in_one_read() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a"]).await;
        // What the frontend asks before it loads a project.
        let rows = query(
            &path,
            "SELECT m.name AS tbl, p.name AS col
               FROM sqlite_master AS m, pragma_table_info(m.name) AS p
              WHERE m.type = 'table'",
            &[],
        )
        .await
        .unwrap();
        let has = |tbl: &str, col: &str| rows.iter().any(|r| r["tbl"] == tbl && r["col"] == col);
        assert!(has("sounds", "path"));
        assert!(has("sounds", "name"));
        assert!(!has("sounds", "no_such_column"));
    }

    #[tokio::test]
    async fn stat_tells_nothing_there_from_cannot_tell() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir
            .path()
            .join("none.sninja")
            .to_string_lossy()
            .into_owned();
        let found = stat(&missing).unwrap();
        assert!(!found.exists && found.stamp.is_none());

        let path = project_with_sounds(dir.path(), &["a"]).await;
        let found = stat(&path).unwrap();
        assert!(found.exists && found.size > 0);
        assert_eq!(found.stamp, stamp_of(&path));

        // A folder is not an empty project.
        let folder = dir.path().join("folder.sninja");
        std::fs::create_dir_all(&folder).unwrap();
        let folder = folder.to_string_lossy().into_owned();
        assert!(stat(&folder).is_err());
        let seen = inspect(&folder).await;
        assert_eq!(seen.status, ProjectStatus::Unreadable);
        assert!(!seen.ok && !seen.is_new);
    }

    /// The project goes bad between two sessions. The next save must not
    /// replace the one good backup with a copy of the bad file.
    #[tokio::test]
    async fn backup_is_not_replaced_by_a_damaged_project() {
        let dir = tempfile::tempdir().unwrap();
        let path = big_project(dir.path(), 400).await;
        let backup = format!("{path}.bak");
        let with_backup = CommitOptions {
            backup: true,
            ..Default::default()
        };
        add_sound(&path, "b", &with_backup).await.unwrap();
        assert_eq!(quick_check(&backup).await, "ok");
        let good_backup = std::fs::read(&backup).unwrap();

        // A page in the middle of `junk` goes bad (bad sector, torn copy).
        let mut bytes = std::fs::read(&path).unwrap();
        let page = bytes.len() / 4096 / 2;
        bytes[page * 4096..page * 4096 + 12].fill(0xEE);
        std::fs::write(&path, &bytes).unwrap();
        assert_ne!(quick_check(&path).await, "ok");

        let report = add_sound(&path, "c", &with_backup).await.unwrap();
        assert_eq!(report.backup, BackupOutcome::Failed);
        assert!(!report.backup_written);
        assert!(report.backup_error.unwrap().contains("integrity check"));
        assert_eq!(std::fs::read(&backup).unwrap(), good_backup);
        assert!(!partial_backup_path(Path::new(&backup)).exists());

        // And the backup is still what restores the project.
        assert_eq!(inspect(&path).await.status, ProjectStatus::Damaged);
        restore_backup(&path).await.unwrap();
        assert_eq!(inspect(&path).await.status, ProjectStatus::Ok);
        assert_eq!(count(&path, "sounds").await, 1);
    }

    #[tokio::test]
    async fn backup_is_only_rotated_by_a_save_that_went_through() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a"]).await;
        let backup = format!("{path}.bak");
        let with_backup = CommitOptions {
            backup: true,
            ..Default::default()
        };
        add_sound(&path, "b", &with_backup).await.unwrap();
        let first_backup = std::fs::read(&backup).unwrap();

        let failing = stmt("INSERT INTO no_such_table (x) VALUES (1)", vec![]);
        assert!(commit(&path, &[failing], &with_backup, &GifDirs::default())
            .await
            .is_err());
        assert_eq!(std::fs::read(&backup).unwrap(), first_backup);
        assert!(!partial_backup_path(Path::new(&backup)).exists());
    }

    #[tokio::test]
    async fn restore_refuses_a_healthy_project() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a"]).await;
        add_sound(
            &path,
            "b",
            &CommitOptions {
                backup: true,
                ..Default::default()
            },
        )
        .await
        .unwrap();
        add_sound(&path, "c", &CommitOptions::default())
            .await
            .unwrap();
        let before = std::fs::read(&path).unwrap();

        let refused = restore_backup(&path).await.unwrap_err();
        assert!(refused.contains("not damaged"), "{refused}");
        assert_eq!(std::fs::read(&path).unwrap(), before);
        let leftovers = std::fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                name.contains(".damaged-") || name.contains(".restoring-")
            })
            .count();
        assert_eq!(leftovers, 0);
    }

    /// Save As while another program is in the middle of a save of the
    /// source: copying its bytes would capture half of that save.
    #[tokio::test(flavor = "multi_thread")]
    async fn copy_refuses_a_source_that_is_being_written() {
        let dir = tempfile::tempdir().unwrap();
        let path = big_project(dir.path(), 2000).await;
        let dst_dir = dir.path().join("dst");
        std::fs::create_dir_all(&dst_dir).unwrap();
        let dst = project_with_sounds(&dst_dir, &["previous", "good", "file"]).await;
        let dst_before = std::fs::read(&dst).unwrap();

        let mut other = connect_write(&path).await.unwrap();
        sqlx::query("PRAGMA cache_size = 5")
            .execute(&mut other)
            .await
            .unwrap();
        sqlx::query("BEGIN").execute(&mut other).await.unwrap();
        sqlx::query("UPDATE junk SET tag = 'uncommitted'")
            .execute(&mut other)
            .await
            .unwrap();
        assert!(std::fs::metadata(format!("{path}-journal")).is_ok_and(|m| m.len() > 0));

        let refused = copy_project(&path, &dst).await;
        sqlx::query("ROLLBACK").execute(&mut other).await.unwrap();
        let _ = other.close().await;

        assert!(refused.unwrap_err().contains("in use"));
        assert_eq!(std::fs::read(&dst).unwrap(), dst_before);
        assert!(!Path::new(&format!("{dst}.partial-{}", std::process::id())).exists());
    }

    #[tokio::test]
    async fn inspect_does_not_call_a_running_save_a_recovery() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a"]).await;
        let mut other = connect_write(&path).await.unwrap();
        sqlx::query("BEGIN IMMEDIATE")
            .execute(&mut other)
            .await
            .unwrap();
        sqlx::query("INSERT INTO sounds (path, name) VALUES ('/x.wav', 'x')")
            .execute(&mut other)
            .await
            .unwrap();
        let seen = inspect(&path).await;
        sqlx::query("ROLLBACK").execute(&mut other).await.unwrap();
        let _ = other.close().await;
        assert_eq!(seen.status, ProjectStatus::Ok);
        assert!(!seen.journal_recovered);
    }

    #[tokio::test]
    async fn extract_leaves_out_sounds_found_elsewhere() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        let none = GifDirs::default();
        commit(&path, &schema(), &CommitOptions::default(), &none)
            .await
            .unwrap();
        let mut add = Vec::new();
        for id in ["kick0001", "snare001"] {
            let audio = dir.path().join(format!("{id}.wav"));
            std::fs::write(&audio, id.as_bytes()).unwrap();
            add.push(stmt(
                "INSERT INTO sounds (path, name, sound_id) VALUES ($1, $2, $2)",
                vec![audio.to_string_lossy().into_owned().into(), id.into()],
            ));
        }
        let embed = CommitOptions {
            embed_audio: Some(true),
            ..Default::default()
        };
        commit(&path, &add, &embed, &none).await.unwrap();
        // Both files vanish from where the project remembers them.
        for id in ["kick0001", "snare001"] {
            std::fs::remove_file(dir.path().join(format!("{id}.wav"))).unwrap();
        }

        let out = dir.path().join("out");
        let located: HashSet<String> = ["snare001".to_string()].into();
        let extracted = extract_media(&path, &out, &located).await.unwrap();
        assert_eq!(extracted.len(), 1);
        assert_eq!(extracted[0].sound_id, "kick0001");
        assert_eq!(std::fs::read_dir(&out).unwrap().count(), 1);
    }

    #[test]
    fn read_capped_stops_at_the_limit() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.wav");
        std::fs::write(&file, [1u8; 10]).unwrap();
        assert_eq!(read_capped(&file, 10).unwrap(), Some(vec![1u8; 10]));
        assert_eq!(read_capped(&file, 9).unwrap(), None);
        assert!(read_capped(&dir.path().join("none.wav"), 10).is_err());
    }

    #[test]
    fn set_mtime_survives_a_time_no_platform_can_store() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.wav");
        std::fs::write(&file, b"x").unwrap();
        // Must come back, with an error or not: a panic would end the app.
        let _ = set_mtime(&file, i64::MAX);
        set_mtime(&file, 1_600_000_000_000).unwrap();
        assert_eq!(file_stat(&file).unwrap().1, 1_600_000_000_000);
    }

    #[test]
    fn stale_temporary_files_are_removed_recent_ones_kept() {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("p.sninja");
        let aged = |name: &str, age: Duration| {
            let file = dir.path().join(name);
            std::fs::write(&file, b"x").unwrap();
            let handle = std::fs::OpenOptions::new().write(true).open(&file).unwrap();
            handle
                .set_modified(std::time::SystemTime::now() - age)
                .unwrap();
            file
        };
        let day = Duration::from_secs(24 * 60 * 60);
        let old_copy = aged("p.sninja.partial-4711", day);
        let old_restore = aged("p.sninja.restoring-12", day);
        let running = aged("p.sninja.partial-4712", Duration::from_secs(5));
        let users_file = aged("p.sninja.partial-notes.txt", day);
        let users_copy = aged("p.sninja.partial-2 old version.sninja", day);
        let old_journal = aged("p.sninja.partial-4711-journal", day);
        let backup = aged("p.sninja.bak", day);
        let other_project = aged("q.sninja.partial-1", day);

        remove_stale_temps(&project.to_string_lossy());
        assert!(!old_copy.exists() && !old_restore.exists() && !old_journal.exists());
        assert!(
            running.exists() && users_file.exists() && backup.exists() && other_project.exists()
        );
        // A name that merely starts like a temporary file is somebody's file.
        assert!(users_copy.exists());
    }

    /// The driver never returns from a statement with a NUL byte in it, with
    /// the project lock held: every later save would wait forever.
    #[tokio::test(flavor = "multi_thread")]
    async fn a_nul_byte_never_reaches_the_driver() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a"]).await;
        let write = "INSERT INTO sounds (path, name) VALUES ('/n.wav', 'n')\0 DROP TABLE sounds";
        let read = "SELECT 1 AS n\0 x";
        assert!(!is_save_statement(write));
        assert!(!is_read_statement(read));

        let target = path.clone();
        let save = tokio::spawn(async move {
            commit(
                &target,
                &[stmt(write, vec![])],
                &CommitOptions::default(),
                &GifDirs::default(),
            )
            .await
        });
        let saved = tokio::time::timeout(Duration::from_secs(10), save).await;
        assert!(saved.expect("the save never returned").unwrap().is_err());

        let target = path.clone();
        let asked = tokio::spawn(async move { query(&target, read, &[]).await });
        let answer = tokio::time::timeout(Duration::from_secs(10), asked).await;
        assert!(answer.expect("the query never returned").unwrap().is_err());
        assert_eq!(count(&path, "sounds").await, 1);
    }

    /// A file that was not there when the project was loaded (a sync tool was
    /// replacing it, the drive hiccuped) loads as a new, empty project. Its
    /// first save must not write that empty board over the real one.
    #[tokio::test]
    async fn a_save_that_creates_a_project_is_refused_when_one_is_there_by_then() {
        let dir = tempfile::tempdir().unwrap();
        let creating = CommitOptions {
            expect_new: true,
            ..Default::default()
        };

        // Nothing there, or an empty file: the save creates the project.
        let fresh = dir
            .path()
            .join("fresh.sninja")
            .to_string_lossy()
            .into_owned();
        commit(&fresh, &schema(), &creating, &GifDirs::default())
            .await
            .unwrap();
        let placeholder = dir
            .path()
            .join("empty.sninja")
            .to_string_lossy()
            .into_owned();
        std::fs::write(&placeholder, b"").unwrap();
        commit(&placeholder, &schema(), &creating, &GifDirs::default())
            .await
            .unwrap();

        // A project is there after all.
        let path = project_with_sounds(dir.path(), &["a", "b"]).await;
        let before = std::fs::read(&path).unwrap();
        let wipe = [stmt("DELETE FROM sounds", vec![])];
        let refused = commit(&path, &wipe, &creating, &GifDirs::default())
            .await
            .unwrap_err();
        assert!(refused.starts_with(PROJECT_CHANGED), "{refused}");
        assert_eq!(std::fs::read(&path).unwrap(), before);
        assert_eq!(count(&path, "sounds").await, 2);
    }

    #[tokio::test]
    async fn commit_refuses_a_batch_that_starts_with_an_allowed_statement() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a", "b"]).await;
        let batch = [stmt(
            "DELETE FROM sounds; PRAGMA journal_mode = WAL",
            vec![],
        )];
        assert!(commit(
            &path,
            &batch,
            &CommitOptions::default(),
            &GifDirs::default()
        )
        .await
        .is_err());
        assert_eq!(count(&path, "sounds").await, 2);
    }

    /// Another program's save that ends while `inspect` waits for the file
    /// leaves no journal behind either. Nothing was interrupted there.
    #[tokio::test(flavor = "multi_thread")]
    async fn inspect_does_not_call_a_finished_save_a_recovery() {
        let dir = tempfile::tempdir().unwrap();
        let path = big_project(dir.path(), 400).await;
        let mut other = connect_write(&path).await.unwrap();
        sqlx::query("BEGIN EXCLUSIVE")
            .execute(&mut other)
            .await
            .unwrap();
        sqlx::query("UPDATE junk SET tag = 'foreign'")
            .execute(&mut other)
            .await
            .unwrap();
        assert!(std::fs::metadata(format!("{path}-journal")).is_ok_and(|m| m.len() > 0));

        let target = path.clone();
        let seen = tokio::spawn(async move { inspect(&target).await });
        tokio::time::sleep(Duration::from_millis(700)).await;
        sqlx::query("COMMIT").execute(&mut other).await.unwrap();
        let _ = other.close().await;

        let seen = seen.await.unwrap();
        assert_eq!(seen.status, ProjectStatus::Ok);
        assert!(!seen.journal_recovered);
    }

    #[tokio::test]
    async fn save_names_the_reason_while_an_older_build_has_the_project_open() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("p.sninja").to_string_lossy().into_owned();
        // Older builds kept one connection open, in WAL mode.
        let mut old = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .connect()
            .await
            .unwrap();
        for statement in schema() {
            sqlx::query(AssertSqlSafe(statement.sql))
                .execute(&mut old)
                .await
                .unwrap();
        }
        let options = CommitOptions {
            backup: true,
            ..Default::default()
        };
        let refused = add_sound(&path, "new", &options).await.unwrap_err();
        let _ = old.close().await;
        assert!(refused.contains("open in another program"), "{refused}");
        assert!(!Path::new(&format!("{path}.bak")).exists());
        // Once the other program is gone the save goes through.
        add_sound(&path, "new", &options).await.unwrap();
    }

    #[tokio::test]
    async fn restore_of_a_missing_project_leaves_no_stray_journal() {
        let dir = tempfile::tempdir().unwrap();
        let path = project_with_sounds(dir.path(), &["a"]).await;
        let options = CommitOptions {
            backup: true,
            ..Default::default()
        };
        add_sound(&path, "b", &options).await.unwrap();
        std::fs::remove_file(&path).unwrap();
        std::fs::write(format!("{path}-journal"), b"stale").unwrap();

        let report = restore_backup(&path).await.unwrap();
        assert_eq!(report.damaged_path, "");
        let names: Vec<String> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert!(
            !names
                .iter()
                .any(|n| n.contains(".damaged-") || n.ends_with("-journal")),
            "{names:?}"
        );
        assert_eq!(count(&path, "sounds").await, 1);
    }
}
