//! Folder projects: a project whose tabs, groups and sounds are folders and
//! files next to the project file.
//!
//! ```text
//! <project>/
//!   project.sninja      settings, colours, order, everything that is not a file
//!   sounds/
//!     loose.mp3         a sound on "All" only
//!     Memes/            a tab
//!       a.mp3
//!       Cats/           a group on that tab
//!         meow.mp3
//!       b.mp3.snlink    the sound of another tab (or of another disk), shown here too
//!     Drums.snlink      a tab whose folder is somewhere else
//!   gifs/               button images
//!   .trash/             what was deleted in the app, so undo can bring it back
//! ```
//!
//! This module only looks and moves. What a difference between the folder
//! and the board means is decided in the frontend (`utils/folderLayout.ts`).
//!
//! A link is a small JSON file ending in `.snlink`, not a symbolic link:
//! Windows needs elevated rights for those, and exFAT sticks, network shares
//! and cloud folders do not keep them. Symbolic links and junctions the user
//! made by hand are followed all the same.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

use crate::task::run_blocking;

const SOUNDS_DIR: &str = "sounds";
const GIFS_DIR: &str = "gifs";
const TRASH_DIR: &str = ".trash";
const TRASH_FOLDERS: &str = "_folders";
const LINK_EXT: &str = "snlink";
/// Marker in a link file, so a stray JSON file is not taken for one.
const LINK_MAGIC: &str = "link";
/// A link file is a few hundred bytes. Anything larger is not ours.
const MAX_LINK_BYTES: u64 = 64 * 1024;
/// Folders below a group are searched this deep. Also ends a loop of links.
const MAX_DEPTH: usize = 12;
/// Event sent when something below the sounds folder changed.
const CHANGED_EVENT: &str = "folder_changed";
/// The folder has to be quiet this long before the event goes out, so a copy
/// of many files gives one event at its end.
const QUIET: Duration = Duration::from_millis(400);

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn text(path: &Path) -> String {
    // Windows hands out `\\?\C:\…` from `canonicalize`; nothing else in the
    // app writes paths that way, and they would not compare equal.
    let s = path.to_string_lossy();
    match s.strip_prefix(r"\\?\UNC\") {
        Some(rest) => format!(r"\\{rest}"),
        None => s.strip_prefix(r"\\?\").unwrap_or(&s).to_string(),
    }
}

/// `path` without `.` and with `..` taken out by dropping the folder before
/// it. Nothing on disk is asked, so it works for a path that is not there.
fn tidy(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    out.push("..");
                }
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// The path as the file system spells it, with links followed. For a path
/// that is not there, its nearest folder that is, plus the rest.
fn real(path: &Path) -> PathBuf {
    let path = tidy(path);
    let mut rest: Vec<std::ffi::OsString> = Vec::new();
    let mut cur = path.as_path();
    loop {
        if let Ok(found) = fs::canonicalize(cur) {
            let mut out = PathBuf::from(text(&found));
            for part in rest.iter().rev() {
                out.push(part);
            }
            return out;
        }
        match (cur.parent(), cur.file_name()) {
            (Some(parent), Some(name)) => {
                rest.push(name.to_os_string());
                cur = parent;
            }
            _ => return path,
        }
    }
}

fn is_inside(path: &Path, root: &Path) -> bool {
    #[cfg(any(windows, target_os = "macos"))]
    {
        let fold = |p: &Path| p.to_string_lossy().to_lowercase().replace('\\', "/");
        let (p, r) = (fold(path), fold(root));
        p == r || p.starts_with(&format!("{}/", r.trim_end_matches('/')))
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        path.starts_with(root)
    }
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default()
}

fn ext_of(name: &str) -> String {
    name.rsplit_once('.')
        .map(|(_, e)| e.to_lowercase())
        .unwrap_or_default()
}

fn mtime_ms(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// A name that must not be a path: no separator, not `.` or `..`, not empty.
fn checked_name(name: &str) -> Result<&str, String> {
    let bad = name.is_empty()
        || name == "."
        || name == ".."
        || name.contains(['/', '\\', '\0'])
        || (cfg!(windows) && name.contains(':'));
    if bad {
        return Err(format!("'{name}' is not a file name"));
    }
    Ok(name)
}

fn project_root(root: &str) -> Result<PathBuf, String> {
    let path = Path::new(root);
    if !path.is_absolute() {
        return Err(format!("'{root}' is not an absolute path"));
    }
    if !path.is_dir() {
        return Err(format!("'{root}' is not a folder"));
    }
    Ok(path.to_path_buf())
}

// ── Link files ────────────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize)]
struct LinkFile {
    /// Always `link`.
    soundninja: String,
    /// `folder` or `file`. Kept so a link whose target is gone still says
    /// whether it stood for a tab or for a sound.
    kind: String,
    /// Absolute, or relative to the folder the link file is in (`/` between
    /// the parts). Relative when both ends are inside the project, so the
    /// project folder can be moved and copied as a whole.
    target: String,
}

struct Link {
    target: PathBuf,
    folder: bool,
}

fn is_link_name(name: &str) -> bool {
    ext_of(name) == LINK_EXT
}

/// `Drums.snlink` → `Drums`.
fn link_stem(name: &str) -> &str {
    name.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(name)
}

fn read_link_file(path: &Path) -> Option<Link> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MAX_LINK_BYTES {
        return None;
    }
    let parsed: LinkFile = serde_json::from_str(&fs::read_to_string(path).ok()?).ok()?;
    if parsed.soundninja != LINK_MAGIC || parsed.target.trim().is_empty() {
        return None;
    }
    let raw = Path::new(parsed.target.trim());
    let target = if raw.is_absolute() {
        tidy(raw)
    } else {
        tidy(&path.parent()?.join(raw))
    };
    Some(Link {
        target,
        folder: parsed.kind == "folder",
    })
}

/// `target` as it is written into a link file in `dir`.
fn link_target_text(dir: &Path, target: &Path, sounds: &Path) -> String {
    let (dir, target, sounds) = (real(dir), real(target), real(sounds));
    if !is_inside(&dir, &sounds) || !is_inside(&target, &sounds) {
        return text(&target);
    }
    let from: Vec<_> = dir.components().collect();
    let to: Vec<_> = target.components().collect();
    let shared = from
        .iter()
        .zip(&to)
        .take_while(|(a, b)| a.as_os_str() == b.as_os_str())
        .count();
    let mut parts: Vec<String> = vec!["..".to_string(); from.len() - shared];
    parts.extend(
        to[shared..]
            .iter()
            .map(|c| c.as_os_str().to_string_lossy().to_string()),
    );
    parts.join("/")
}

fn write_link_file(path: &Path, target: &Path, folder: bool, sounds: &Path) -> Result<(), String> {
    let dir = path.parent().ok_or("link without a folder")?;
    let link = LinkFile {
        soundninja: LINK_MAGIC.to_string(),
        kind: if folder { "folder" } else { "file" }.to_string(),
        target: link_target_text(dir, target, sounds),
    };
    let json = serde_json::to_string_pretty(&link).map_err(err)?;
    crate::fsx::write_atomic(path, |file| {
        use std::io::Write;
        file.write_all(json.as_bytes()).map_err(err)
    })
}

/// A symbolic link or a Windows junction.
fn is_os_link(path: &Path) -> bool {
    fs::read_link(path).is_ok()
}

// ── Scan ──────────────────────────────────────────────────────────────────────

/// A tab folder (`Memes`) or a group folder (`Memes/Cats`).
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScanDir {
    /// Path below the sounds folder, `/` between the parts. For a folder
    /// link this is the name the link gives it, not where it points.
    pub rel: String,
    /// The folder the files are really in.
    pub abs: String,
    /// The folder is a link to somewhere else.
    pub linked: bool,
    /// A link whose target is not there (a disk that is not plugged in).
    pub missing: bool,
}

/// A sound, or a link to one.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScanFile {
    /// `rel` of the tab or group folder it counts for; empty for the sounds
    /// folder itself. Files deeper than a group count for that group.
    pub dir: String,
    /// The audio file: the file itself, or what the link points to.
    pub path: String,
    pub link: bool,
    /// A link whose target is not there.
    pub missing: bool,
    pub size: u64,
    pub mtime_ms: i64,
}

/// What `folder_scan` found below the sounds folder.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct FolderScan {
    pub sounds_dir: String,
    pub dirs: Vec<ScanDir>,
    pub files: Vec<ScanFile>,
}

struct Scanner<'a> {
    exts: &'a [String],
    out: FolderScan,
    /// Folders already walked, by their real path: a link that leads back
    /// into its own folder is walked once.
    seen: HashSet<PathBuf>,
}

impl Scanner<'_> {
    fn is_audio(&self, name: &str) -> bool {
        self.exts.contains(&ext_of(name))
    }

    /// `dir` is the folder on disk, `rel` what it counts as (at most two
    /// parts), `depth` how far below the sounds folder it is.
    fn walk(&mut self, dir: &Path, rel: &str, depth: usize) {
        if depth > MAX_DEPTH || !self.seen.insert(real(dir)) {
            return;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|e| e.file_name());
        for entry in entries {
            let name = entry.file_name().to_string_lossy().to_string();
            // Dot files are the system's (`.DS_Store`) or half-written ones.
            if name.starts_with('.') || name.contains(".partial-") {
                continue;
            }
            let path = entry.path();
            if is_link_name(&name) {
                self.link_file(&path, &name, rel, depth);
                continue;
            }
            let os_link = is_os_link(&path);
            match fs::metadata(&path) {
                Ok(meta) if meta.is_dir() => {
                    let abs = if os_link { real(&path) } else { path.clone() };
                    self.folder(&abs, &name, rel, depth, os_link, false);
                }
                Ok(meta) if meta.is_file() && self.is_audio(&name) => {
                    let target = if os_link { real(&path) } else { path.clone() };
                    self.out.files.push(ScanFile {
                        dir: rel.to_string(),
                        path: text(&target),
                        link: os_link,
                        missing: false,
                        size: meta.len(),
                        mtime_ms: mtime_ms(&meta),
                    });
                }
                Ok(_) => {}
                // A symbolic link to nothing. Without the target there is no
                // telling a folder from a file; an audio name is taken as one.
                Err(_) if os_link && self.is_audio(&name) => {
                    self.out.files.push(ScanFile {
                        dir: rel.to_string(),
                        path: text(&real(&path)),
                        link: true,
                        missing: true,
                        size: 0,
                        mtime_ms: 0,
                    });
                }
                Err(_) => {}
            }
        }
    }

    fn folder(
        &mut self,
        abs: &Path,
        name: &str,
        rel: &str,
        depth: usize,
        linked: bool,
        missing: bool,
    ) {
        // Two levels have a meaning: tab and group. Below that, everything
        // belongs to the group.
        let own = if depth < 2 {
            let own = if rel.is_empty() {
                name.to_string()
            } else {
                format!("{rel}/{name}")
            };
            self.out.dirs.push(ScanDir {
                rel: own.clone(),
                abs: text(abs),
                linked,
                missing,
            });
            own
        } else {
            rel.to_string()
        };
        if !missing {
            self.walk(abs, &own, depth + 1);
        }
    }

    fn link_file(&mut self, path: &Path, name: &str, rel: &str, depth: usize) {
        let Some(link) = read_link_file(path) else {
            return;
        };
        let meta = fs::metadata(&link.target).ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(link.folder);
        if is_dir {
            self.folder(
                &link.target,
                link_stem(name),
                rel,
                depth,
                true,
                meta.is_none(),
            );
            return;
        }
        self.out.files.push(ScanFile {
            dir: rel.to_string(),
            path: text(&link.target),
            link: true,
            missing: meta.is_none(),
            size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
            mtime_ms: meta.as_ref().map(mtime_ms).unwrap_or(0),
        });
    }
}

fn normalize_exts(exts: Vec<String>) -> Vec<String> {
    let out: Vec<String> = exts
        .into_iter()
        .map(|e| e.trim_start_matches('.').to_lowercase())
        .filter(|e| !e.is_empty())
        .collect();
    if out.is_empty() {
        vec!["mp3".into(), "wav".into(), "ogg".into()]
    } else {
        out
    }
}

fn scan(root: &Path, exts: &[String]) -> Result<FolderScan, String> {
    let sounds = root.join(SOUNDS_DIR);
    // Not there is an error and not an empty folder: an empty answer would
    // read as "every sound was deleted".
    if !sounds.is_dir() {
        return Err(format!("'{}' is not a folder", sounds.display()));
    }
    fs::read_dir(&sounds).map_err(|e| format!("{}: {e}", sounds.display()))?;
    let mut scanner = Scanner {
        exts,
        out: FolderScan {
            sounds_dir: text(&sounds),
            ..FolderScan::default()
        },
        seen: HashSet::new(),
    };
    scanner.walk(&sounds, "", 0);
    Ok(scanner.out)
}

/// Creates what a folder project has besides its file: `sounds` and `gifs`.
/// Folders that are there are left as they are.
#[tauri::command(async)]
pub fn folder_init(root: String) -> Result<(), String> {
    let root = Path::new(&root);
    if !root.is_absolute() {
        return Err(format!("'{}' is not an absolute path", root.display()));
    }
    fs::create_dir_all(root.join(SOUNDS_DIR)).map_err(err)?;
    fs::create_dir_all(root.join(GIFS_DIR)).map_err(err)?;
    Ok(())
}

/// What it takes to copy a project's sounds into a new project folder.
#[derive(Serialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FolderEstimate {
    /// Sounds that are there and would be copied.
    pub files: usize,
    /// Sounds that are at none of the paths given.
    pub missing: usize,
    /// Size of the files to copy.
    pub bytes: u64,
    /// Room on the disk the folder is on. `None` when it cannot be told.
    pub free_bytes: Option<u64>,
    /// A folder can be made there.
    pub writable: bool,
    /// Something is at that place already.
    pub taken: bool,
}

/// Looks at the sounds of a project and at the place its folder is to go.
/// Creates nothing that stays.
#[tauri::command]
pub async fn folder_estimate(target: String, paths: Vec<String>) -> Result<FolderEstimate, String> {
    run_blocking(move || estimate(Path::new(&target), &paths)).await
}

fn estimate(target: &Path, paths: &[String]) -> Result<FolderEstimate, String> {
    if !target.is_absolute() {
        return Err(format!("'{}' is not an absolute path", target.display()));
    }
    let mut out = FolderEstimate::default();
    for path in paths {
        match fs::metadata(path) {
            Ok(meta) if meta.is_file() => {
                out.files += 1;
                out.bytes += meta.len();
            }
            _ => out.missing += 1,
        }
    }
    out.taken = match fs::read_dir(target) {
        Ok(mut entries) => entries.next().is_some(),
        Err(_) => fs::symlink_metadata(target).is_ok(),
    };
    // The folder itself is not there yet: ask the closest one that is.
    if let Some(place) = target.ancestors().find(|p| p.is_dir()) {
        out.writable = crate::paths::is_writable(place);
        out.free_bytes = fs4::available_space(place).ok();
    }
    Ok(out)
}

/// Lists the tabs, groups and sounds below `<root>/sounds`. Fails when that
/// folder cannot be read, so that a disk that is away is never mistaken for
/// an empty project.
#[tauri::command]
pub async fn folder_scan(root: String, exts: Vec<String>) -> Result<FolderScan, String> {
    run_blocking(move || scan(&project_root(&root)?, &normalize_exts(exts))).await
}

// ── Operations ────────────────────────────────────────────────────────────────

/// One change to the folder. A `dir` is a path below the sounds folder as
/// the scan names it (`Memes/Cats`), and may lead through a folder link.
#[derive(Deserialize, Debug)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum Op {
    /// Create a tab or group folder.
    MakeDir { dir: String },
    /// Rename a tab or group folder. A linked folder keeps its target; its
    /// link is renamed.
    RenameDir { from: String, to: String },
    /// Take a tab or group folder away. A link is removed and its target
    /// left alone. A folder that still holds files goes to the trash.
    RemoveDir { dir: String },
    /// Move a sound that is already part of the project.
    MoveFile { from: String, dir: String },
    /// Copy a file from anywhere into the project.
    CopyFile { from: String, dir: String },
    /// Put a sound back that `Trash` took: the file called `name`, as the
    /// trash can hold several for one button. `from` is where the board last
    /// knew it, in case it never went to the trash.
    Restore {
        id: String,
        name: String,
        from: String,
        dir: String,
    },
    /// Move a sound to the project's trash, under the id of its button.
    Trash { path: String, id: String },
    /// Put a link to `target` into `dir`. `name` names a folder link.
    WriteLink {
        dir: String,
        target: String,
        #[serde(default)]
        folder: bool,
        #[serde(default)]
        name: Option<String>,
    },
    /// Remove every link in `dir` that points to `target`.
    RemoveLink { dir: String, target: String },
}

/// Answer to one [`Op`]. `path` is where the file is now.
#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct OpResult {
    pub ok: bool,
    pub path: Option<String>,
    pub error: Option<String>,
}

struct Project {
    root: PathBuf,
    sounds: PathBuf,
}

/// What a name below a folder stands for.
enum Slot {
    /// A folder of that name.
    Dir(PathBuf),
    /// A link (file or symbolic) of that name. `at` is the link itself.
    Link {
        at: PathBuf,
        target: PathBuf,
    },
    Free,
}

impl Project {
    fn new(root: &str) -> Result<Self, String> {
        let root = project_root(root)?;
        let sounds = root.join(SOUNDS_DIR);
        fs::create_dir_all(&sounds).map_err(err)?;
        Ok(Self { root, sounds })
    }

    fn trash(&self) -> PathBuf {
        self.root.join(TRASH_DIR)
    }

    fn slot(parent: &Path, name: &str) -> Slot {
        let plain = parent.join(name);
        if is_os_link(&plain) {
            return Slot::Link {
                target: real(&plain),
                at: plain,
            };
        }
        if plain.is_dir() {
            return Slot::Dir(plain);
        }
        let file = parent.join(format!("{name}.{LINK_EXT}"));
        match read_link_file(&file) {
            Some(link) => Slot::Link {
                at: file,
                target: link.target,
            },
            None => Slot::Free,
        }
    }

    fn parts(rel: &str) -> Result<Vec<&str>, String> {
        let parts: Vec<&str> = rel.split('/').filter(|p| !p.is_empty()).collect();
        if parts.len() > 2 {
            return Err(format!("'{rel}' is deeper than a group"));
        }
        for part in &parts {
            checked_name(part)?;
        }
        Ok(parts)
    }

    /// The folder on disk a `dir` stands for. With `create`, missing plain
    /// folders are made; a link is never made here.
    fn dir(&self, rel: &str, create: bool) -> Result<PathBuf, String> {
        let mut cur = self.sounds.clone();
        for part in Self::parts(rel)? {
            cur = match Self::slot(&cur, part) {
                Slot::Dir(path) => path,
                Slot::Link { target, .. } => target,
                Slot::Free if create => {
                    let path = cur.join(part);
                    fs::create_dir(&path).map_err(|e| format!("{}: {e}", path.display()))?;
                    path
                }
                Slot::Free => return Err(format!("'{rel}' is not a folder of the project")),
            };
        }
        if create && !cur.is_dir() {
            return Err(format!("'{}' cannot be reached", cur.display()));
        }
        Ok(cur)
    }

    /// The sounds folder and every folder a link in it leads to: the places
    /// a file may be moved from, into or out of.
    fn managed_roots(&self) -> Vec<PathBuf> {
        let mut roots = vec![real(&self.sounds)];
        let look = |dir: &Path, roots: &mut Vec<PathBuf>| -> Vec<PathBuf> {
            let mut children = Vec::new();
            for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
                let path = entry.path();
                let name = entry.file_name().to_string_lossy().to_string();
                if is_link_name(&name) {
                    if let Some(link) = read_link_file(&path).filter(|l| l.target.is_dir()) {
                        roots.push(real(&link.target));
                        children.push(link.target);
                    }
                } else if path.is_dir() {
                    if is_os_link(&path) {
                        roots.push(real(&path));
                    }
                    children.push(path);
                }
            }
            children
        };
        for tab in look(&self.sounds, &mut roots) {
            look(&tab, &mut roots);
        }
        roots
    }

    fn managed(&self, path: &Path) -> Result<PathBuf, String> {
        let path = real(path);
        if self
            .managed_roots()
            .iter()
            .any(|root| is_inside(&path, root))
        {
            Ok(path)
        } else {
            Err(format!("'{}' is not part of the project", path.display()))
        }
    }
}

/// `dir/name`, or `dir/stem (2).ext`, `(3)`… when that is taken.
fn free_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if fs::symlink_metadata(&first).is_err() {
        return first;
    }
    // `a.mp3.snlink` keeps both endings: the number goes before `.mp3`.
    let (base, link_ext) = match name.strip_suffix(&format!(".{LINK_EXT}")) {
        Some(base) => (base, format!(".{LINK_EXT}")),
        None => (name, String::new()),
    };
    let (stem, ext) = match base.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem, format!(".{ext}")),
        _ => (base, String::new()),
    };
    for n in 2..10_000 {
        let candidate = dir.join(format!("{stem} ({n}){ext}{link_ext}"));
        if fs::symlink_metadata(&candidate).is_err() {
            return candidate;
        }
    }
    dir.join(format!("{stem} ({}){ext}{link_ext}", now_ms()))
}

fn now_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

/// Rename, or copy and delete when the two are on different disks.
fn move_path(from: &Path, to: &Path) -> Result<(), String> {
    if fs::rename(from, to).is_ok() {
        return Ok(());
    }
    if from.is_dir() {
        copy_tree(from, to)?;
        fs::remove_dir_all(from).map_err(err)
    } else {
        fs::copy(from, to).map_err(|e| format!("{}: {e}", to.display()))?;
        fs::remove_file(from).map_err(err)
    }
}

fn copy_tree(from: &Path, to: &Path) -> Result<(), String> {
    fs::create_dir_all(to).map_err(err)?;
    for entry in fs::read_dir(from).map_err(err)?.flatten() {
        let target = to.join(entry.file_name());
        if entry.path().is_dir() {
            copy_tree(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), &target).map_err(err)?;
        }
    }
    Ok(())
}

fn same_file(a: &Path, b: &Path) -> bool {
    let (a, b) = (real(a), real(b));
    is_inside(&a, &b) && is_inside(&b, &a)
}

/// The file to bring back from `kept`, the trash of one button: the one
/// called `name`. Any other only when the sound is not at `from` either, for
/// a file that was renamed after the board was last saved.
fn pick_trashed(kept: &Path, name: &str, from: &Path) -> Option<PathBuf> {
    let files: Vec<PathBuf> = fs::read_dir(kept)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .collect();
    let named = files.iter().find(|p| file_name(p) == name);
    if named.is_some() || from.is_file() {
        return named.cloned();
    }
    files.into_iter().next()
}

/// The id of a button, as the folder name in the trash. Letters and digits
/// only, so it cannot name anything outside.
fn checked_id(id: &str) -> Result<&str, String> {
    if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(format!("'{id}' is not a sound id"));
    }
    Ok(id)
}

/// Whether there is a file anywhere below `dir`. Folders alone, however
/// deep, are nothing worth keeping. A folder that cannot be read counts as
/// holding one: what is in it is not known.
fn holds_files(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return true;
    };
    entries.flatten().any(|entry| {
        let path = entry.path();
        // A link is a file here, also one to a folder: it is not followed.
        if path.is_dir() && !is_os_link(&path) {
            holds_files(&path)
        } else {
            true
        }
    })
}

impl Project {
    fn apply(&self, op: Op) -> Result<Option<PathBuf>, String> {
        match op {
            Op::MakeDir { dir } => self.dir(&dir, true).map(Some),
            Op::RenameDir { from, to } => self.rename_dir(&from, &to).map(Some),
            Op::RemoveDir { dir } => self.remove_dir(&dir).map(|()| None),
            Op::MoveFile { from, dir } => {
                let from = self.managed(Path::new(&from))?;
                let target_dir = self.dir(&dir, true)?;
                if same_file(from.parent().unwrap_or(&from), &target_dir) {
                    return Ok(Some(from));
                }
                let to = free_path(&target_dir, &file_name(&from));
                move_path(&from, &to)?;
                Ok(Some(to))
            }
            Op::CopyFile { from, dir } => {
                let from = PathBuf::from(from);
                if !from.is_file() {
                    return Err(format!("'{}' is not a file", from.display()));
                }
                let to = free_path(&self.dir(&dir, true)?, &file_name(&from));
                fs::copy(&from, &to).map_err(|e| format!("{}: {e}", to.display()))?;
                Ok(Some(to))
            }
            Op::Restore {
                id,
                name,
                from,
                dir,
            } => {
                let target_dir = self.dir(&dir, true)?;
                let kept = self.trash().join(checked_id(&id)?);
                if let Some(trashed) = pick_trashed(&kept, &name, Path::new(&from)) {
                    let to = free_path(&target_dir, &file_name(&trashed));
                    move_path(&trashed, &to)?;
                    // Goes only when nothing else is in it.
                    let _ = fs::remove_dir(&kept);
                    return Ok(Some(to));
                }
                // Never trashed: the file is where it was, or somewhere else
                // in the project.
                let from = self.managed(Path::new(&from))?;
                if !from.is_file() {
                    return Err(format!("'{}' is gone", from.display()));
                }
                if same_file(from.parent().unwrap_or(&from), &target_dir) {
                    return Ok(Some(from));
                }
                let to = free_path(&target_dir, &file_name(&from));
                move_path(&from, &to)?;
                Ok(Some(to))
            }
            Op::Trash { path, id } => {
                let from = self.managed(Path::new(&path))?;
                if !from.is_file() {
                    // Already gone: nothing to keep, nothing in the way.
                    return Ok(None);
                }
                let kept = self.trash().join(checked_id(&id)?);
                fs::create_dir_all(&kept).map_err(err)?;
                // A button that got another sound several times leaves a file
                // each time. They are told apart by name, and the latest of a
                // name is the one the board means.
                let to = kept.join(file_name(&from));
                if to.exists() {
                    move_path(&to, &free_path(&kept, &file_name(&from)))?;
                }
                move_path(&from, &to)?;
                Ok(Some(to))
            }
            Op::WriteLink {
                dir,
                target,
                folder,
                name,
            } => {
                let target = tidy(Path::new(&target));
                if !target.is_absolute() {
                    return Err(format!("'{}' is not an absolute path", target.display()));
                }
                let into = self.dir(&dir, true)?;
                let name = match &name {
                    Some(name) => format!("{}.{LINK_EXT}", checked_name(name)?),
                    None => format!("{}.{LINK_EXT}", file_name(&target)),
                };
                if let Some(existing) = self.links_to(&into, &target).into_iter().next() {
                    return Ok(Some(existing));
                }
                let at = free_path(&into, &name);
                write_link_file(&at, &target, folder, &self.sounds)?;
                Ok(Some(at))
            }
            Op::RemoveLink { dir, target } => {
                let Ok(from) = self.dir(&dir, false) else {
                    return Ok(None);
                };
                for link in self.links_to(&from, Path::new(&target)) {
                    fs::remove_file(&link).map_err(err)?;
                }
                Ok(None)
            }
        }
    }

    /// The links in `dir` (files and symbolic ones) that lead to `target`.
    fn links_to(&self, dir: &Path, target: &Path) -> Vec<PathBuf> {
        let target = real(target);
        let mut out = Vec::new();
        for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let points_to = if is_link_name(&name) {
                read_link_file(&path).map(|l| real(&l.target))
            } else if is_os_link(&path) {
                Some(real(&path))
            } else {
                None
            };
            if points_to.is_some_and(|p| same_file(&p, &target)) {
                out.push(path);
            }
        }
        out
    }

    fn rename_dir(&self, from: &str, to: &str) -> Result<PathBuf, String> {
        let (from_parts, to_parts) = (Self::parts(from)?, Self::parts(to)?);
        let (Some(old), Some(new)) = (from_parts.last(), to_parts.last()) else {
            return Err("the sounds folder itself cannot be renamed".into());
        };
        if from_parts.len() != to_parts.len()
            || from_parts[..from_parts.len() - 1] != to_parts[..to_parts.len() - 1]
        {
            return Err(format!("'{from}' and '{to}' are not in the same folder"));
        }
        let parent = self.dir(&from_parts[..from_parts.len() - 1].join("/"), false)?;
        // Only the spelling changes (`memes` → `Memes`): on Windows and on a
        // Mac the new name "is there" already, and it is this very folder.
        let same_entry = old.to_lowercase() == new.to_lowercase();
        if !same_entry && !matches!(Self::slot(&parent, new), Slot::Free) {
            return Err(format!("'{to}' is there already"));
        }
        match Self::slot(&parent, old) {
            Slot::Dir(path) => {
                let target = parent.join(new);
                fs::rename(&path, &target).map_err(err)?;
                Ok(target)
            }
            Slot::Link { at, target } => {
                // The link gets the new name; what it points to is not ours
                // to rename.
                let named = if is_link_name(&file_name(&at)) {
                    parent.join(format!("{new}.{LINK_EXT}"))
                } else {
                    parent.join(new)
                };
                fs::rename(&at, &named).map_err(err)?;
                Ok(target)
            }
            Slot::Free => Err(format!("'{from}' is not a folder of the project")),
        }
    }

    fn remove_dir(&self, rel: &str) -> Result<(), String> {
        let parts = Self::parts(rel)?;
        let Some(name) = parts.last() else {
            return Err("the sounds folder itself cannot be removed".into());
        };
        let Ok(parent) = self.dir(&parts[..parts.len() - 1].join("/"), false) else {
            return Ok(());
        };
        match Self::slot(&parent, name) {
            Slot::Free => Ok(()),
            // Only the link goes. The folder it leads to belongs to the user.
            Slot::Link { at, .. } => {
                if at.is_dir() && !is_link_name(&file_name(&at)) {
                    // A junction or a link to a folder: removed as a folder
                    // on Windows, as a file elsewhere. Neither follows it.
                    fs::remove_dir(&at)
                        .or_else(|_| fs::remove_file(&at))
                        .map_err(err)
                } else {
                    fs::remove_file(&at).map_err(err)
                }
            }
            Slot::Dir(path) => {
                if !holds_files(&path) {
                    return fs::remove_dir_all(&path).map_err(err);
                }
                // What is left in it is nothing the board knows (pictures,
                // notes, a format it does not play): kept, out of the way.
                let folders = self.trash().join(TRASH_FOLDERS);
                fs::create_dir_all(&folders).map_err(err)?;
                let to = free_path(&folders, &format!("{}_{name}", now_ms()));
                move_path(&path, &to)
            }
        }
    }
}

/// Carries out `ops` in order. Each gets its own answer: one that fails does
/// not stop the ones after it, because every one is safe on its own (nothing
/// is ever written over, and a file leaves its place only for the trash).
#[tauri::command]
pub async fn folder_apply(root: String, ops: Vec<Op>) -> Result<Vec<OpResult>, String> {
    run_blocking(move || {
        let project = Project::new(&root)?;
        Ok(ops
            .into_iter()
            .map(|op| match project.apply(op) {
                Ok(path) => OpResult {
                    ok: true,
                    path: path.map(|p| text(&p)),
                    error: None,
                },
                Err(error) => OpResult {
                    ok: false,
                    path: None,
                    error: Some(error),
                },
            })
            .collect())
    })
    .await
}

/// Copies the button images of one folder project to another (Save As).
/// Images that are there already are left alone.
#[tauri::command]
pub async fn folder_copy_gifs(from_root: String, to_root: String) -> Result<(), String> {
    run_blocking(move || {
        let from = Path::new(&from_root).join(GIFS_DIR);
        let to = Path::new(&to_root).join(GIFS_DIR);
        if !from.is_dir() || same_file(&from, &to) {
            return Ok(());
        }
        fs::create_dir_all(&to).map_err(err)?;
        for entry in fs::read_dir(&from).map_err(err)?.flatten() {
            let target = to.join(entry.file_name());
            if entry.path().is_file() && !target.exists() {
                fs::copy(entry.path(), &target).map_err(err)?;
            }
        }
        Ok(())
    })
    .await
}

/// Copies the button images `ids` out of the app's image library into the
/// project's `gifs` folder: a project that becomes a folder project takes
/// its images along. Images that are there already, and ids the library does
/// not hold (they are stored inside the project file), are left alone.
#[tauri::command]
pub async fn folder_adopt_gifs(
    app: AppHandle,
    root: String,
    ids: Vec<String>,
) -> Result<(), String> {
    let library = crate::gifcache::library_dir(&app)?;
    run_blocking(move || adopt_gifs(&library, &Path::new(&root).join(GIFS_DIR), &ids)).await
}

fn adopt_gifs(library: &Path, to: &Path, ids: &[String]) -> Result<(), String> {
    use crate::gifcache::{extension_for, hit_on_disk, is_content_hash};

    fs::create_dir_all(to).map_err(err)?;
    // Ids come from the interface and end up in file names.
    for id in ids.iter().filter(|id| is_content_hash(id)) {
        if hit_on_disk(to, id).is_some() {
            continue;
        }
        let Some(found) = hit_on_disk(library, id) else {
            continue;
        };
        // The `.mime` file goes last: an image is found by it, so one whose
        // copy was cut short is not taken for complete.
        let names = [
            format!("{id}.{}", extension_for(&found.mime)),
            format!("{id}.poster.png"),
            format!("{id}.mime"),
        ];
        for name in names {
            let from = library.join(&name);
            if from.is_file() {
                fs::copy(&from, to.join(&name)).map_err(err)?;
            }
        }
    }
    Ok(())
}

/// `<folder of the project file>/gifs`: where a folder project keeps its
/// button images.
pub(crate) fn gifs_dir_of(project_file: &str) -> Option<PathBuf> {
    Some(Path::new(project_file).parent()?.join(GIFS_DIR))
}

// ── Watching ──────────────────────────────────────────────────────────────────

struct Watch {
    root: String,
    /// Dropping it stops the watcher and, through the closed channel, the
    /// thread that sends the events.
    _watcher: notify::RecommendedWatcher,
}

static WATCH: Mutex<Option<Watch>> = Mutex::new(None);

fn start_watch(app: AppHandle, root: &str) -> Result<Watch, String> {
    use notify::Watcher;

    let project = Project::new(root)?;
    let (tx, rx) = channel::<()>();
    let notify_tx: Sender<()> = tx;
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        // Reading a file is no change to the folder.
        if event.is_ok_and(|e| !e.kind.is_access()) {
            let _ = notify_tx.send(());
        }
    })
    .map_err(err)?;
    // A link's target is watched too: the watcher does not follow links.
    for dir in project.managed_roots() {
        // One that cannot be watched (a share without change notices) still
        // gets synced whenever the window is focused.
        let _ = watcher.watch(&dir, notify::RecursiveMode::Recursive);
    }

    let event_root = root.to_string();
    std::thread::Builder::new()
        .name("folder-watch".into())
        .spawn(move || {
            // Ends when the watcher, and with it the sender, is dropped.
            while rx.recv().is_ok() {
                loop {
                    match rx.recv_timeout(QUIET) {
                        Ok(()) => continue,
                        Err(RecvTimeoutError::Timeout) => break,
                        Err(RecvTimeoutError::Disconnected) => return,
                    }
                }
                let _ = app.emit(CHANGED_EVENT, &event_root);
            }
        })
        .map_err(err)?;

    Ok(Watch {
        root: root.to_string(),
        _watcher: watcher,
    })
}

/// Watches the sounds folder of the project at `root` (and the folders its
/// links lead to) and sends `folder_changed` when something there changed.
/// One project is watched at a time; `None` stops watching. Calling it again
/// for the same project picks up links that were added since.
#[tauri::command]
pub async fn folder_watch(app: AppHandle, root: Option<String>) -> Result<(), String> {
    run_blocking(move || {
        let next = match &root {
            Some(root) => Some(start_watch(app, root)?),
            None => None,
        };
        let mut current = WATCH.lock().map_err(err)?;
        *current = next;
        Ok(())
    })
    .await
}

/// The project `folder_watch` is watching, if any.
#[tauri::command(async)]
pub fn folder_watched() -> Option<String> {
    WATCH.lock().ok()?.as_ref().map(|w| w.root.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn exts() -> Vec<String> {
        normalize_exts(vec![])
    }

    fn project() -> (tempfile::TempDir, Project) {
        let tmp = tempfile::tempdir().unwrap();
        folder_init(tmp.path().to_string_lossy().to_string()).unwrap();
        let project = Project::new(&tmp.path().to_string_lossy()).unwrap();
        (tmp, project)
    }

    fn touch(path: &Path, bytes: &[u8]) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }

    #[test]
    fn estimate_adds_up_the_sounds_and_looks_at_the_place() {
        let tmp = tempfile::tempdir().unwrap();
        touch(&tmp.path().join("a.wav"), &[0; 30]);
        touch(&tmp.path().join("b.wav"), &[0; 12]);
        let paths: Vec<String> = ["a.wav", "b.wav", "gone.wav"]
            .iter()
            .map(|n| text(&tmp.path().join(n)))
            .collect();

        let free = tmp.path().join("deep").join("Board");
        let seen = estimate(&free, &paths).unwrap();
        assert_eq!((seen.files, seen.missing, seen.bytes), (2, 1, 42));
        assert!(seen.writable && !seen.taken);
        assert!(seen.free_bytes.is_some());
        // Looking leaves nothing behind.
        assert!(!tmp.path().join("deep").exists());

        fs::create_dir_all(&free).unwrap();
        assert!(
            !estimate(&free, &[]).unwrap().taken,
            "an empty folder is free"
        );
        touch(&free.join("notes.txt"), b"x");
        assert!(estimate(&free, &[]).unwrap().taken);
        assert!(estimate(Path::new("Board"), &[]).is_err());
    }

    #[test]
    fn adopt_gifs_copies_what_the_library_holds() {
        let tmp = tempfile::tempdir().unwrap();
        let library = tmp.path().join("library");
        let to = tmp.path().join("project").join(GIFS_DIR);
        touch(&library.join("abc.mime"), b"image/gif");
        touch(&library.join("abc.gif"), b"gif");
        touch(&library.join("abc.poster.png"), b"png");
        touch(&library.join("other.mime"), b"image/gif");
        touch(&library.join("other.gif"), b"gif");
        // Already in the project: kept as it is.
        touch(&library.join("kept.mime"), b"image/gif");
        touch(&library.join("kept.gif"), b"library");
        touch(&to.join("kept.mime"), b"image/gif");
        touch(&to.join("kept.gif"), b"project");

        let ids = ["abc", "kept", "unknown", "../other"].map(String::from);
        adopt_gifs(&library, &to, &ids).unwrap();

        assert_eq!(fs::read(to.join("abc.gif")).unwrap(), b"gif");
        assert!(to.join("abc.poster.png").is_file());
        assert!(to.join("abc.mime").is_file());
        assert_eq!(fs::read(to.join("kept.gif")).unwrap(), b"project");
        assert!(!to.join("other.gif").exists());
        assert!(library.join("abc.gif").is_file());
    }

    fn scanned(project: &Project) -> FolderScan {
        scan(&project.root, &exts()).unwrap()
    }

    fn dirs(scan: &FolderScan) -> Vec<&str> {
        scan.dirs.iter().map(|d| d.rel.as_str()).collect()
    }

    fn find<'a>(scan: &'a FolderScan, name: &str) -> &'a ScanFile {
        scan.files
            .iter()
            .find(|f| f.path.ends_with(name))
            .unwrap_or_else(|| panic!("{name} not in scan"))
    }

    #[test]
    fn scan_reads_tabs_groups_and_loose_sounds() {
        let (_tmp, p) = project();
        touch(&p.sounds.join("loose.mp3"), b"1");
        touch(&p.sounds.join("Memes/a.wav"), b"22");
        touch(&p.sounds.join("Memes/Cats/meow.ogg"), b"333");
        touch(&p.sounds.join("Memes/Cats/deep/er/purr.mp3"), b"4");
        touch(&p.sounds.join("Memes/notes.txt"), b"x");
        touch(&p.sounds.join("Memes/.hidden.mp3"), b"x");
        fs::create_dir_all(p.sounds.join("Empty")).unwrap();

        let scan = scanned(&p);
        assert_eq!(dirs(&scan), ["Empty", "Memes", "Memes/Cats"]);
        assert_eq!(scan.files.len(), 4);
        assert_eq!(find(&scan, "loose.mp3").dir, "");
        assert_eq!(find(&scan, "a.wav").dir, "Memes");
        assert_eq!(find(&scan, "a.wav").size, 2);
        assert_eq!(find(&scan, "meow.ogg").dir, "Memes/Cats");
        // Deeper than a group still belongs to the group.
        assert_eq!(find(&scan, "purr.mp3").dir, "Memes/Cats");
    }

    #[test]
    fn scan_of_a_project_without_sounds_folder_is_an_error() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(scan(tmp.path(), &exts()).is_err());
    }

    #[test]
    fn a_sound_link_inside_the_project_is_relative_and_survives_a_move() {
        let (tmp, p) = project();
        let home = p.sounds.join("Memes/a.mp3");
        touch(&home, b"1");
        let at = p
            .apply(Op::WriteLink {
                dir: "Other".into(),
                target: text(&home),
                folder: false,
                name: None,
            })
            .unwrap()
            .unwrap();
        assert_eq!(file_name(&at), "a.mp3.snlink");
        let json = fs::read_to_string(&at).unwrap();
        assert!(json.contains("\"../Memes/a.mp3\""), "{json}");

        // The whole project is moved: the link still finds the sound.
        let moved = tmp
            .path()
            .parent()
            .unwrap()
            .join(format!("moved-{}", now_ms()));
        fs::rename(tmp.path(), &moved).unwrap();
        let scan = scan(&moved, &exts()).unwrap();
        let link = scan.files.iter().find(|f| f.link).unwrap();
        assert_eq!(link.dir, "Other");
        assert!(!link.missing);
        assert!(same_file(
            Path::new(&link.path),
            &moved.join("sounds/Memes/a.mp3")
        ));
        fs::rename(&moved, tmp.path()).unwrap();
    }

    #[test]
    fn writing_the_same_link_twice_keeps_one() {
        let (_tmp, p) = project();
        let home = p.sounds.join("Memes/a.mp3");
        touch(&home, b"1");
        let link = || Op::WriteLink {
            dir: "Other".into(),
            target: text(&home),
            folder: false,
            name: None,
        };
        let first = p.apply(link()).unwrap();
        assert_eq!(p.apply(link()).unwrap(), first);
        assert_eq!(scanned(&p).files.iter().filter(|f| f.link).count(), 1);

        p.apply(Op::RemoveLink {
            dir: "Other".into(),
            target: text(&home),
        })
        .unwrap();
        assert_eq!(scanned(&p).files.iter().filter(|f| f.link).count(), 0);
    }

    #[test]
    fn a_folder_link_is_a_tab_whose_files_stay_where_they_are() {
        let (_tmp, p) = project();
        let outside = tempfile::tempdir().unwrap();
        touch(&outside.path().join("kick.wav"), b"1");
        touch(&outside.path().join("Snares/s.wav"), b"1");
        p.apply(Op::WriteLink {
            dir: "".into(),
            target: text(outside.path()),
            folder: true,
            name: Some("Drums".into()),
        })
        .unwrap();

        let scan = scanned(&p);
        assert_eq!(dirs(&scan), ["Drums", "Drums/Snares"]);
        assert!(scan.dirs[0].linked && !scan.dirs[0].missing);
        assert_eq!(find(&scan, "kick.wav").dir, "Drums");
        assert!(!find(&scan, "kick.wav").link);
        assert_eq!(find(&scan, "s.wav").dir, "Drums/Snares");

        // A new group in the linked tab is made where the tab really is.
        let made = p
            .apply(Op::MakeDir {
                dir: "Drums/Hats".into(),
            })
            .unwrap()
            .unwrap();
        assert!(same_file(&made, &outside.path().join("Hats")));

        // Renaming the tab renames the link, not the folder it leads to.
        p.apply(Op::RenameDir {
            from: "Drums".into(),
            to: "Kit".into(),
        })
        .unwrap();
        assert!(outside.path().join("kick.wav").is_file());
        assert_eq!(dirs(&scanned(&p)), ["Kit", "Kit/Hats", "Kit/Snares"]);

        // Removing the tab removes the link only.
        p.apply(Op::RemoveDir { dir: "Kit".into() }).unwrap();
        assert!(outside.path().join("kick.wav").is_file());
        assert!(scanned(&p).dirs.is_empty());
        assert!(!p.trash().exists());
    }

    #[test]
    fn a_folder_link_to_a_missing_disk_is_reported_not_emptied() {
        let (_tmp, p) = project();
        let gone = p.root.join("not-there");
        write_link_file(&p.sounds.join("Drums.snlink"), &gone, true, &p.sounds).unwrap();
        let scan = scanned(&p);
        assert_eq!(dirs(&scan), ["Drums"]);
        assert!(scan.dirs[0].linked && scan.dirs[0].missing);
    }

    #[test]
    fn move_keeps_both_files_when_the_name_is_taken() {
        let (_tmp, p) = project();
        touch(&p.sounds.join("A/x.mp3"), b"from a");
        touch(&p.sounds.join("B/x.mp3"), b"in b");
        let to = p
            .apply(Op::MoveFile {
                from: text(&p.sounds.join("A/x.mp3")),
                dir: "B".into(),
            })
            .unwrap()
            .unwrap();
        assert_eq!(file_name(&to), "x (2).mp3");
        assert_eq!(fs::read(p.sounds.join("B/x.mp3")).unwrap(), b"in b");
        assert_eq!(fs::read(&to).unwrap(), b"from a");
        assert!(!p.sounds.join("A/x.mp3").exists());
    }

    #[test]
    fn a_file_outside_the_project_is_never_moved_or_trashed() {
        let (_tmp, p) = project();
        let outside = tempfile::tempdir().unwrap();
        let file = outside.path().join("mine.mp3");
        touch(&file, b"1");
        assert!(p
            .apply(Op::MoveFile {
                from: text(&file),
                dir: "A".into()
            })
            .is_err());
        assert!(p
            .apply(Op::Trash {
                path: text(&file),
                id: "abc".into()
            })
            .is_err());
        assert!(file.is_file());
        // Copying it in is fine, and leaves it where it was.
        let copy = p
            .apply(Op::CopyFile {
                from: text(&file),
                dir: "A".into(),
            })
            .unwrap()
            .unwrap();
        assert!(file.is_file() && copy.is_file());
    }

    #[test]
    fn trash_and_restore_bring_a_sound_back() {
        let (_tmp, p) = project();
        let file = p.sounds.join("A/x.mp3");
        touch(&file, b"sound");
        p.apply(Op::Trash {
            path: text(&file),
            id: "ab12cd34".into(),
        })
        .unwrap();
        assert!(!file.exists());
        assert!(scanned(&p).files.is_empty());

        let back = p
            .apply(Op::Restore {
                id: "ab12cd34".into(),
                name: "x.mp3".into(),
                from: text(&file),
                dir: "B".into(),
            })
            .unwrap()
            .unwrap();
        assert!(same_file(&back, &p.sounds.join("B/x.mp3")));
        assert_eq!(fs::read(&back).unwrap(), b"sound");
        assert!(!p.trash().join("ab12cd34").exists());
    }

    #[test]
    fn the_trash_keeps_every_file_a_button_had() {
        let (_tmp, p) = project();
        let trash = |name: &str, bytes: &[u8]| {
            let file = p.sounds.join("A").join(name);
            touch(&file, bytes);
            p.apply(Op::Trash {
                path: text(&file),
                id: "ab12cd34".into(),
            })
            .unwrap();
        };
        trash("x.mp3", b"first");
        trash("x (2).wav", b"second");
        // The same name again: the older file stays, under another one.
        trash("x (2).wav", b"third");
        let kept = p.trash().join("ab12cd34");
        assert_eq!(fs::read_dir(&kept).unwrap().count(), 3);

        let now = p.sounds.join("A/x (3).wav");
        touch(&now, b"now");
        let restore = |name: &str, from: &Path| {
            p.apply(Op::Restore {
                id: "ab12cd34".into(),
                name: name.into(),
                from: text(from),
                dir: "A".into(),
            })
            .map(|at| fs::read(at.unwrap()).unwrap())
        };
        assert_eq!(restore("x (2).wav", &now).unwrap(), b"third");
        assert_eq!(restore("x.mp3", &now).unwrap(), b"first");
        // A name that is not there: the file that is in place, not any other.
        assert_eq!(restore("y.mp3", &now).unwrap(), b"now");
        // Nothing in place: what the trash has is better than nothing.
        assert_eq!(
            restore("y.mp3", &p.sounds.join("A/gone.mp3")).unwrap(),
            b"second"
        );
        assert!(!kept.exists());
    }

    #[test]
    fn trash_refuses_an_id_that_is_a_path() {
        let (_tmp, p) = project();
        let file = p.sounds.join("x.mp3");
        touch(&file, b"1");
        assert!(p
            .apply(Op::Trash {
                path: text(&file),
                id: "../x".into()
            })
            .is_err());
        assert!(file.is_file());
    }

    #[test]
    fn removing_a_folder_keeps_what_the_board_does_not_know() {
        let (_tmp, p) = project();
        // Empty group folders inside do not make a tab worth keeping.
        fs::create_dir_all(p.sounds.join("Empty/Group")).unwrap();
        touch(&p.sounds.join("Full/cover.png"), b"1");
        p.apply(Op::RemoveDir {
            dir: "Empty".into(),
        })
        .unwrap();
        p.apply(Op::RemoveDir { dir: "Full".into() }).unwrap();
        assert!(scanned(&p).dirs.is_empty());
        let kept: Vec<_> = fs::read_dir(p.trash().join(TRASH_FOLDERS))
            .unwrap()
            .flatten()
            .collect();
        assert_eq!(kept.len(), 1);
        assert!(kept[0].path().join("cover.png").is_file());
    }

    #[test]
    fn dir_names_cannot_leave_the_sounds_folder() {
        let (_tmp, p) = project();
        assert!(p
            .apply(Op::MakeDir {
                dir: "../out".into()
            })
            .is_err());
        assert!(p
            .apply(Op::MakeDir {
                dir: "a/b/c".into()
            })
            .is_err());
        assert!(p.apply(Op::RemoveDir { dir: "".into() }).is_err());
        assert!(!p.root.join("out").exists());
    }

    #[test]
    fn rename_dir_refuses_a_name_that_is_taken() {
        let (_tmp, p) = project();
        fs::create_dir_all(p.sounds.join("A")).unwrap();
        fs::create_dir_all(p.sounds.join("B")).unwrap();
        assert!(p
            .apply(Op::RenameDir {
                from: "A".into(),
                to: "B".into()
            })
            .is_err());
        p.apply(Op::RenameDir {
            from: "A".into(),
            to: "C".into(),
        })
        .unwrap();
        assert_eq!(dirs(&scanned(&p)), ["B", "C"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_symbolic_link_made_by_hand_is_followed() {
        let (_tmp, p) = project();
        let outside = tempfile::tempdir().unwrap();
        touch(&outside.path().join("kick.wav"), b"1");
        std::os::unix::fs::symlink(outside.path(), p.sounds.join("Drums")).unwrap();
        // A link back into the project must not loop.
        std::os::unix::fs::symlink(&p.sounds, outside.path().join("back")).unwrap();

        let scan = scanned(&p);
        assert!(scan.dirs.iter().any(|d| d.rel == "Drums" && d.linked));
        assert_eq!(find(&scan, "kick.wav").dir, "Drums");

        p.apply(Op::RemoveDir {
            dir: "Drums".into(),
        })
        .unwrap();
        assert!(outside.path().join("kick.wav").is_file());
        assert!(!p.sounds.join("Drums").exists());
    }
}
