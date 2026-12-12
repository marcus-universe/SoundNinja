//! Soundboard ZIP export / import with progress events.
//!
//! Both directions are all-or-nothing on disk. An export is written next to
//! its target and renamed into place once complete; an import is unpacked into
//! a staging folder that only becomes the project folder when every entry made
//! it. A failure half way leaves no partial archive and no half project.

use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::fsx::write_atomic;
use crate::task::run_blocking;

/// One file of an export: `src` is read from disk and stored in the archive
/// under the relative path `dest_rel`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipCopyEntry {
    pub src: String,
    pub dest_rel: String,
}

/// Payload of `soundboard_export_progress` and `soundboard_import_progress`.
/// `current` of `total` archive entries are done; `percent` is the same as a
/// whole number from 0 to 100. Entries count alike whatever their size.
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TransferProgress {
    pub percent: u32,
    pub current: u32,
    pub total: u32,
}

/// Upper bounds for an imported archive: generous for a real soundboard, small
/// enough that a crafted ZIP cannot fill the disk or stall the app.
#[derive(Debug, Clone, Copy)]
struct ImportLimits {
    max_entries: usize,
    /// Total size after decompression.
    max_bytes: u64,
}

const IMPORT_LIMITS: ImportLimits = ImportLimits {
    max_entries: 50_000,
    max_bytes: 16 * 1024 * 1024 * 1024,
};

/// Entries at or above this size need ZIP64 records. They are only written
/// when needed so ordinary exports stay readable by every unzip tool.
const ZIP64_THRESHOLD: u64 = u32::MAX as u64;

const PROJECT_FILE: &str = "project.sninja";

fn emit_progress(app: &AppHandle, event: &str, current: u32, total: u32) {
    let percent = if total == 0 {
        100
    } else {
        ((current as u64 * 100) / total as u64) as u32
    };
    let _ = app.emit(
        event,
        TransferProgress {
            percent,
            current,
            total,
        },
    );
}

/// A path inside an archive with `/` as separator, or an error when it could
/// lead out of the folder it is unpacked to: absolute paths, anything with a
/// `:` (drive letters), NUL bytes, and empty, `.` or `..` segments are refused.
/// Applied to the names written on export and to every entry read on import.
pub(crate) fn sanitize_zip_rel(rel: &str) -> Result<String, String> {
    let norm = rel.replace('\\', "/");
    if norm.starts_with('/') || norm.contains('\0') || norm.contains(':') {
        return Err(format!("invalid zip path: {rel}"));
    }
    if norm
        .split('/')
        .any(|seg| seg.is_empty() || seg == "." || seg == "..")
    {
        return Err(format!("invalid zip path: {rel}"));
    }
    Ok(norm)
}

/// Where an archive entry lands below `dest`. `sanitize_zip_rel` has already
/// refused absolute paths, drive letters and `..`, so the join cannot leave
/// `dest`; the prefix check is a second line of defence.
fn safe_extract_path(dest: &Path, rel: &str) -> Result<PathBuf, String> {
    let rel = sanitize_zip_rel(rel)?;
    let out = dest.join(Path::new(&rel));
    if !out.starts_with(dest) {
        return Err("zip path escapes destination".into());
    }
    Ok(out)
}

/// Creates a new, empty folder `soundninja-<milliseconds>-<process>-<count>`
/// in the system temp directory and returns its path. An export builds its
/// `project.sninja` there. The caller removes the folder when done; nothing
/// here cleans it up.
///
/// The name is not the time alone: two calls in the same millisecond, or two
/// running apps, would otherwise share a folder and one would delete the
/// other's files.
#[tauri::command(async)]
pub fn make_temp_dir() -> Result<String, String> {
    static COUNT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let pid = std::process::id();
    loop {
        let n = COUNT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("soundninja-{ms}-{pid}-{n}"));
        match fs::create_dir(&dir) {
            Ok(()) => return Ok(dir.to_string_lossy().to_string()),
            // Left behind by an earlier run with the same process id.
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
}

/// Packs `entries` into a ZIP at `zip_path` and emits
/// `soundboard_export_progress` after each one. An existing file at
/// `zip_path` is replaced, but only by a complete archive.
///
/// Fails when an entry name is not a safe relative path (before anything is
/// written) or a source file cannot be read; the error names the file.
#[tauri::command]
pub async fn export_soundboard_zip(
    app: AppHandle,
    zip_path: String,
    entries: Vec<ZipCopyEntry>,
) -> Result<(), String> {
    run_blocking(move || {
        write_archive(Path::new(&zip_path), &entries, &|current, total| {
            emit_progress(&app, "soundboard_export_progress", current, total)
        })
    })
    .await
}

/// Pack `entries` into `zip_path`. The archive appears under its final name
/// only when it is complete; an existing file there survives a failed export.
fn write_archive(
    zip_path: &Path,
    entries: &[ZipCopyEntry],
    progress: &dyn Fn(u32, u32),
) -> Result<(), String> {
    let total = (entries.len() as u32).max(1);
    progress(0, total);
    // Refuse a bad entry name before anything is written.
    let names = entries
        .iter()
        .map(|entry| sanitize_zip_rel(&entry.dest_rel))
        .collect::<Result<Vec<_>, _>>()?;

    write_atomic(zip_path, |file| {
        let mut zip = ZipWriter::new(file);
        for (i, (entry, name)) in entries.iter().zip(&names).enumerate() {
            let mut src = File::open(&entry.src).map_err(|e| format!("{}: {e}", entry.src))?;
            let len = src.metadata().map(|m| m.len()).unwrap_or(0);
            let opts = SimpleFileOptions::default()
                .compression_method(CompressionMethod::Deflated)
                .large_file(len >= ZIP64_THRESHOLD);
            zip.start_file(name.as_str(), opts)
                .map_err(|e| e.to_string())?;
            // Streamed: a long recording never sits in memory as a whole.
            io::copy(&mut src, &mut zip).map_err(|e| format!("{}: {e}", entry.src))?;
            progress((i + 1) as u32, total);
        }
        zip.finish().map_err(|e| e.to_string())?;
        Ok(())
    })?;
    progress(total, total);
    Ok(())
}

/// Unpacks a soundboard ZIP into a new project folder and returns the path of
/// the `project.sninja` in it, emitting `soundboard_import_progress` per
/// entry. The folder is `dest_dir`, or `dest_dir_2`, `dest_dir_3`, … when that
/// name is taken, so the returned path tells the caller where it ended up.
///
/// Fails without leaving a project behind when the archive has no
/// `project.sninja`, holds an unsafe entry name, or exceeds `IMPORT_LIMITS`.
/// See `extract_archive` for the details.
#[tauri::command]
pub async fn import_soundboard_zip(
    app: AppHandle,
    zip_path: String,
    dest_dir: String,
) -> Result<String, String> {
    run_blocking(move || {
        extract_archive(
            Path::new(&zip_path),
            Path::new(&dest_dir),
            IMPORT_LIMITS,
            &|current, total| emit_progress(&app, "soundboard_import_progress", current, total),
        )
        .map(|project| project.to_string_lossy().into_owned())
    })
    .await
}

/// Unpack a soundboard archive into a new folder and return the path of its
/// `project.sninja`.
///
/// The folder is `dest`, or `dest_2`, `dest_3`, … when that name is taken:
/// nothing that already exists is unpacked into. The archive is checked first
/// (entry count, entry names, declared size, presence of a project file).
/// Extraction then goes to a staging folder beside the target, which is
/// renamed into place at the end and removed on any failure, so a failed
/// import leaves no half project. (If that removal itself fails, for example
/// because a scanner holds a file, the `.importing-…` folder stays behind.)
fn extract_archive(
    zip_path: &Path,
    dest: &Path,
    limits: ImportLimits,
    progress: &dyn Fn(u32, u32),
) -> Result<PathBuf, String> {
    let file = File::open(zip_path).map_err(|e| e.to_string())?;
    let mut archive = ZipArchive::new(file).map_err(|e| e.to_string())?;

    if archive.len() > limits.max_entries {
        return Err(format!(
            "ZIP has too many entries ({}, limit {})",
            archive.len(),
            limits.max_entries
        ));
    }
    let mut has_project = false;
    let mut declared_bytes = 0u64;
    for i in 0..archive.len() {
        let entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().map_err(|e| e.to_string())?.replace('\\', "/");
        let rel = sanitize_zip_rel(name.trim_end_matches('/'))?;
        if cfg!(windows) && rel.split('/').any(is_windows_device_name) {
            return Err(format!("invalid zip path: {name}"));
        }
        declared_bytes = declared_bytes.saturating_add(entry.size());
        has_project |= name == PROJECT_FILE || name.ends_with("/project.sninja");
    }
    if !has_project {
        return Err("ZIP is missing project.sninja".into());
    }
    if declared_bytes > limits.max_bytes {
        return Err(too_large(limits));
    }
    let dest = &free_folder(dest)?;
    let staging = staging_dir(dest)?;
    let _ = fs::remove_dir_all(&staging);
    let unpacked = extract_into(&mut archive, &staging, limits, progress)
        .and_then(|()| promote_staging(&staging, dest));
    if let Err(e) = unpacked {
        let _ = fs::remove_dir_all(&staging);
        return Err(e);
    }

    let project = dest.join(PROJECT_FILE);
    if project.exists() {
        return Ok(project);
    }
    // A ZIP of a folder: the project file sits one or more levels down.
    files_below(dest)
        .into_iter()
        .find(|path| path.file_name().and_then(|n| n.to_str()) == Some(PROJECT_FILE))
        .ok_or_else(|| "project.sninja not found after extract".into())
}

fn too_large(limits: ImportLimits) -> String {
    format!(
        "ZIP unpacks to more than {} GiB",
        limits.max_bytes / (1024 * 1024 * 1024)
    )
}

fn dir_has_entries(dir: &Path) -> bool {
    fs::read_dir(dir).is_ok_and(|mut entries| entries.next().is_some())
}

/// `dest` if nothing is there (or only an empty folder), otherwise the first
/// free `dest_2`, `dest_3`, …. The caller suggests a name from the list of
/// projects, which does not show every folder: a ZIP of a folder unpacks to
/// `Name/Name/project.sninja`, and `Name` then holds no project file itself.
fn free_folder(dest: &Path) -> Result<PathBuf, String> {
    if !dir_has_entries(dest) && !dest.is_file() {
        return Ok(dest.to_path_buf());
    }
    let name = dest
        .file_name()
        .ok_or_else(|| format!("'{}' is not a folder path", dest.display()))?
        .to_string_lossy()
        .into_owned();
    (2..1000)
        .map(|n| dest.with_file_name(format!("{name}_{n}")))
        .find(|candidate| !candidate.exists())
        .ok_or_else(|| format!("'{}' already exists", dest.display()))
}

/// Names Windows maps to devices whatever folder they are in, with or without
/// an extension. Creating `NUL.wav` or `COM1` opens the device instead of a
/// file, so an archive carrying such entries is refused there.
fn is_windows_device_name(segment: &str) -> bool {
    let stem = segment.split('.').next().unwrap_or("").trim_end();
    let upper = stem.to_ascii_uppercase();
    matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (upper.len() == 4
            && (upper.starts_with("COM") || upper.starts_with("LPT"))
            && upper.as_bytes()[3].is_ascii_digit()
            && upper.as_bytes()[3] != b'0')
}

/// Sibling of `dest`, so the final rename stays on one filesystem. Unique per
/// import, so two imports never share (or clear) each other's staging folder.
fn staging_dir(dest: &Path) -> Result<PathBuf, String> {
    static SEQUENCE: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let mut name = dest
        .file_name()
        .ok_or_else(|| format!("'{}' is not a folder path", dest.display()))?
        .to_os_string();
    name.push(format!(
        ".importing-{}-{}",
        std::process::id(),
        SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ));
    Ok(dest.with_file_name(name))
}

fn extract_into(
    archive: &mut ZipArchive<File>,
    staging: &Path,
    limits: ImportLimits,
    progress: &dyn Fn(u32, u32),
) -> Result<(), String> {
    fs::create_dir_all(staging).map_err(|e| e.to_string())?;
    let total = (archive.len() as u32).max(1);
    progress(0, total);

    // The size a ZIP declares for an entry is only a claim. The budget counts
    // the bytes that really come out of the decompressor.
    let mut budget = limits.max_bytes;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        let name = entry.name().map_err(|e| e.to_string())?.replace('\\', "/");
        if name.ends_with('/') {
            let dir = safe_extract_path(staging, name.trim_end_matches('/'))?;
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        } else {
            let out = safe_extract_path(staging, &name)?;
            if let Some(parent) = out.parent() {
                fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            let mut outfile = File::create(&out).map_err(|e| e.to_string())?;
            // One byte past the budget is enough to know it was exceeded.
            let written = io::copy(
                &mut entry.by_ref().take(budget.saturating_add(1)),
                &mut outfile,
            )
            .map_err(|e| e.to_string())?;
            if written > budget {
                return Err(too_large(limits));
            }
            budget -= written;
        }
        progress((i + 1) as u32, total);
    }
    Ok(())
}

/// Turn the staging folder into the project folder.
fn promote_staging(staging: &Path, dest: &Path) -> Result<(), String> {
    // `dest` may exist as an empty folder; a rename needs the name to be free.
    let _ = fs::remove_dir(dest);
    // A virus scanner or indexer can hold a freshly written file for a moment,
    // which makes the rename fail on Windows. A few short retries cover that.
    let mut last = None;
    for attempt in 0..5 {
        if attempt > 0 {
            std::thread::sleep(Duration::from_millis(150));
        }
        match fs::rename(staging, dest) {
            Ok(()) => return Ok(()),
            Err(e) => last = Some(e),
        }
    }
    Err(last.map_or_else(|| "rename failed".to_owned(), |e| e.to_string()))
}

/// Every file below `root`, in no particular order.
fn files_below(root: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(rd) = fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                stack.push(p);
            } else {
                out.push(p);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::{
        extract_archive, extract_into, sanitize_zip_rel, write_archive, ImportLimits, ZipCopyEntry,
        IMPORT_LIMITS,
    };
    use std::fs;
    use std::path::Path;

    fn entry(src: &Path, dest_rel: &str) -> ZipCopyEntry {
        ZipCopyEntry {
            src: src.to_string_lossy().into_owned(),
            dest_rel: dest_rel.to_owned(),
        }
    }

    fn names_in(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    /// A board with a project file and one sound, packed into `board.zip`.
    fn sample_zip(dir: &Path, sound_bytes: usize) -> std::path::PathBuf {
        let project = dir.join("src-project.sninja");
        let sound = dir.join("src-sound.wav");
        fs::write(&project, b"project").unwrap();
        fs::write(&sound, vec![7u8; sound_bytes]).unwrap();
        let zip = dir.join("board.zip");
        write_archive(
            &zip,
            &[
                entry(&project, "project.sninja"),
                entry(&sound, "sounds/a.wav"),
            ],
            &|_, _| {},
        )
        .unwrap();
        fs::remove_file(project).unwrap();
        fs::remove_file(sound).unwrap();
        zip
    }

    #[test]
    fn sanitize_zip_rel_rejects_parent_dir() {
        assert!(sanitize_zip_rel("../etc/passwd").is_err());
        assert!(sanitize_zip_rel("/abs").is_err());
        assert!(sanitize_zip_rel("a/../../etc/passwd").is_err());
        assert!(sanitize_zip_rel("C:/Windows/system.ini").is_err());
        assert!(sanitize_zip_rel("foo/./bar.wav").is_err());
    }

    #[test]
    fn sanitize_zip_rel_normalizes_slashes() {
        assert_eq!(sanitize_zip_rel("a\\b\\c.wav").unwrap(), "a/b/c.wav");
        assert_eq!(sanitize_zip_rel("foo..bar.wav").unwrap(), "foo..bar.wav");
    }

    #[test]
    fn export_then_import_round_trips_every_file() {
        let dir = tempfile::tempdir().unwrap();
        let zip = sample_zip(dir.path(), 4_000);
        let dest = dir.path().join("Imported");

        let project = extract_archive(&zip, &dest, IMPORT_LIMITS, &|_, _| {}).unwrap();

        assert_eq!(project, dest.join("project.sninja"));
        assert_eq!(fs::read(&project).unwrap(), b"project");
        assert_eq!(
            fs::read(dest.join("sounds").join("a.wav")).unwrap(),
            vec![7u8; 4_000]
        );
        // Nothing but the archive and the finished project folder is left.
        assert_eq!(names_in(dir.path()), ["Imported", "board.zip"]);
    }

    #[test]
    fn export_leaves_no_partial_zip() {
        let dir = tempfile::tempdir().unwrap();
        let good = dir.path().join("good.wav");
        fs::write(&good, b"audio").unwrap();
        let zip = dir.path().join("out.zip");
        fs::write(&zip, b"previous export").unwrap();

        let missing = dir.path().join("missing.wav");
        let result = write_archive(
            &zip,
            &[entry(&good, "good.wav"), entry(&missing, "missing.wav")],
            &|_, _| {},
        );

        assert!(result.is_err());
        // The earlier archive is intact and no temp file is left beside it.
        assert_eq!(fs::read(&zip).unwrap(), b"previous export");
        assert_eq!(names_in(dir.path()), ["good.wav", "out.zip"]);
    }

    #[test]
    fn export_rejects_a_bad_entry_name_before_writing() {
        let dir = tempfile::tempdir().unwrap();
        let good = dir.path().join("good.wav");
        fs::write(&good, b"audio").unwrap();
        let zip = dir.path().join("out.zip");

        assert!(write_archive(&zip, &[entry(&good, "../escape.wav")], &|_, _| {}).is_err());
        assert_eq!(names_in(dir.path()), ["good.wav"]);
    }

    #[test]
    fn import_rejects_an_archive_that_declares_too_much() {
        let dir = tempfile::tempdir().unwrap();
        let zip = sample_zip(dir.path(), 4_000);
        let dest = dir.path().join("Imported");
        let limits = ImportLimits {
            max_entries: 10,
            max_bytes: 1_000,
        };

        let err = extract_archive(&zip, &dest, limits, &|_, _| {}).unwrap_err();

        assert!(err.contains("unpacks to more than"), "{err}");
        assert_eq!(names_in(dir.path()), ["board.zip"]);
    }

    /// An archive whose size fields claim less than it holds gets past the
    /// check up front and is stopped while unpacking. Whatever was written by
    /// then is removed again.
    #[test]
    fn import_rejects_oversized_and_cleans_up() {
        const REAL: u32 = 70_001;
        const CLAIMED: u32 = 10;
        let dir = tempfile::tempdir().unwrap();
        let zip = sample_zip(dir.path(), REAL as usize);
        // Rewrite the uncompressed-size fields (local header and central
        // directory) of the sound entry.
        let mut bytes = fs::read(&zip).unwrap();
        let (real, claimed) = (REAL.to_le_bytes(), CLAIMED.to_le_bytes());
        let mut patched = 0;
        for at in 0..bytes.len() - 3 {
            if bytes[at..at + 4] == real {
                bytes[at..at + 4].copy_from_slice(&claimed);
                patched += 1;
            }
        }
        assert!(patched >= 1, "size field not found");
        fs::write(&zip, bytes).unwrap();
        let dest = dir.path().join("Imported");
        let limits = ImportLimits {
            max_entries: 10,
            max_bytes: 1_000,
        };

        assert!(extract_archive(&zip, &dest, limits, &|_, _| {}).is_err());

        assert_eq!(names_in(dir.path()), ["board.zip"]);
    }

    #[test]
    fn windows_device_names_are_recognised() {
        use super::is_windows_device_name;
        for name in ["NUL", "nul.wav", "COM1", "lpt9.txt", "Aux", "con .wav"] {
            assert!(is_windows_device_name(name), "{name}");
        }
        for name in [
            "null.wav",
            "COM0",
            "COM10",
            "console.wav",
            "a.nul",
            "sounds",
        ] {
            assert!(!is_windows_device_name(name), "{name}");
        }
    }

    /// The size check before extraction trusts the archive's own numbers. The
    /// byte budget during extraction does not, and stops a lying archive.
    #[test]
    fn extraction_stops_at_the_byte_budget() {
        let dir = tempfile::tempdir().unwrap();
        let zip = sample_zip(dir.path(), 4_000);
        let mut archive = zip::ZipArchive::new(fs::File::open(&zip).unwrap()).unwrap();
        let staging = dir.path().join("staging");
        let limits = ImportLimits {
            max_entries: 10,
            max_bytes: 1_000,
        };

        let err = extract_into(&mut archive, &staging, limits, &|_, _| {}).unwrap_err();

        assert!(err.contains("unpacks to more than"), "{err}");
        // Never more than one byte past the budget reaches the disk.
        let sound = staging.join("sounds").join("a.wav");
        assert!(fs::metadata(sound).map(|m| m.len()).unwrap_or(0) <= 1_001);
    }

    #[test]
    fn import_rejects_too_many_entries() {
        let dir = tempfile::tempdir().unwrap();
        let zip = sample_zip(dir.path(), 10);
        let dest = dir.path().join("Imported");
        let limits = ImportLimits {
            max_entries: 1,
            max_bytes: 1_000_000,
        };

        let err = extract_archive(&zip, &dest, limits, &|_, _| {}).unwrap_err();

        assert!(err.contains("too many entries"), "{err}");
        assert_eq!(names_in(dir.path()), ["board.zip"]);
    }

    #[test]
    fn import_never_unpacks_into_an_existing_folder() {
        let dir = tempfile::tempdir().unwrap();
        let zip = sample_zip(dir.path(), 10);
        let dest = dir.path().join("Existing");
        fs::create_dir_all(&dest).unwrap();
        fs::write(dest.join("project.sninja"), b"mine").unwrap();

        let project = extract_archive(&zip, &dest, IMPORT_LIMITS, &|_, _| {}).unwrap();

        // The taken name is left alone; the board lands beside it.
        assert_eq!(fs::read(dest.join("project.sninja")).unwrap(), b"mine");
        assert_eq!(
            project,
            dir.path().join("Existing_2").join("project.sninja")
        );
        assert_eq!(
            names_in(dir.path()),
            ["Existing", "Existing_2", "board.zip"]
        );

        // And again: the same archive can be imported any number of times.
        let again = extract_archive(&zip, &dest, IMPORT_LIMITS, &|_, _| {}).unwrap();
        assert_eq!(again, dir.path().join("Existing_3").join("project.sninja"));
    }

    #[test]
    fn import_without_a_project_file_touches_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let sound = dir.path().join("a.wav");
        fs::write(&sound, b"audio").unwrap();
        let zip = dir.path().join("sounds.zip");
        write_archive(&zip, &[entry(&sound, "a.wav")], &|_, _| {}).unwrap();
        let dest = dir.path().join("Imported");

        let err = extract_archive(&zip, &dest, IMPORT_LIMITS, &|_, _| {}).unwrap_err();

        assert!(err.contains("missing project.sninja"), "{err}");
        assert!(!dest.exists());
    }
}
