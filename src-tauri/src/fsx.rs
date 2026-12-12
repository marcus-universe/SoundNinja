//! Unrestricted absolute-path file helpers.
//!
//! The Projects and Themes folders can live anywhere on disk (portable exe
//! dir or a user-chosen location), which is outside the tauri-plugin-fs
//! AppData scope. These commands run in Rust — unaffected by the frontend
//! filesystem scope — so the UI can read/write theme CSS, list fonts and copy
//! font files regardless of where the data folders were relocated.

use serde::Serialize;
use std::collections::VecDeque;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

/// Write a file so that `path` only ever holds the old or the complete new
/// content, never a torn mix: the data goes to a sibling temp file, is flushed
/// to disk, and is then renamed over the target. A crash, a full disk or an
/// error from `write` leaves the previous file untouched and removes the temp
/// file.
pub(crate) fn write_atomic(
    path: &Path,
    write: impl FnOnce(&mut File) -> Result<(), String>,
) -> Result<(), String> {
    static SEQUENCE: AtomicU32 = AtomicU32::new(0);

    // A link is followed, so the file it points to is the one replaced. A
    // rename onto the link itself would swap the link for a regular file.
    let resolved = if path.is_symlink() {
        fs::canonicalize(path).ok()
    } else {
        None
    };
    let path = resolved.as_deref().unwrap_or(path);

    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // Unique per process and per call, so two writers never share a temp file.
    let mut name = path
        .file_name()
        .ok_or_else(|| format!("'{}' has no file name", path.display()))?
        .to_os_string();
    name.push(format!(
        ".partial-{}-{}",
        std::process::id(),
        SEQUENCE.fetch_add(1, Ordering::Relaxed)
    ));
    let tmp = path.with_file_name(name);

    let result = File::create(&tmp)
        .map_err(|e| e.to_string())
        .and_then(|mut file| {
            // The new file takes over the mode of the one it replaces (a theme
            // made read-only for others stays that way).
            if let Ok(existing) = fs::metadata(path) {
                let _ = file.set_permissions(existing.permissions());
            }
            write(&mut file)?;
            // The rename is only atomic for data that has reached the disk.
            file.sync_all().map_err(|e| e.to_string())
            // `file` closes here; Windows cannot rename an open file.
        })
        .and_then(|()| fs::rename(&tmp, path).map_err(|e| e.to_string()));
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

/// Contents of a UTF-8 text file anywhere on disk; the frontend loads theme
/// CSS with it. Fails when the file is missing, unreadable or not valid UTF-8.
///
/// The path is not checked here. Requests from the web UI are confined to the
/// themes and fonts folders before they reach this command (see
/// `webui::rpc_path_allowed`).
#[tauri::command(async)]
pub fn read_text_file_abs(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

/// Reads a binary file and returns its base64-encoded contents. Used to load
/// uploaded font files into the frontend as `@font-face` data URLs.
#[tauri::command(async)]
pub fn read_file_base64_abs(path: String) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD, Engine as _};
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    Ok(STANDARD.encode(bytes))
}

/// Replaces the file at `path` with `contents`, creating missing parent
/// folders. The frontend saves theme CSS with it. Goes through `write_atomic`:
/// when it fails, the file that was there before is still intact.
#[tauri::command(async)]
pub fn write_text_file_abs(path: String, contents: String) -> Result<(), String> {
    use std::io::Write as _;
    // Themes and settings exports: an interrupted write must not leave a
    // truncated file where a working one was.
    write_atomic(Path::new(&path), |file| {
        file.write_all(contents.as_bytes())
            .map_err(|e| e.to_string())
    })
}

/// Whether a file or folder is at `path`. Also `false` when that cannot be
/// told, for example for lack of permission.
#[tauri::command(async)]
pub fn path_exists_abs(path: String) -> bool {
    Path::new(&path).exists()
}

/// Creates the folder together with any missing parents. A folder that is
/// already there is not an error.
#[tauri::command(async)]
pub fn make_dir_abs(path: String) -> Result<(), String> {
    fs::create_dir_all(&path).map_err(|e| e.to_string())
}

/// Shows a folder in the system's file manager, creating it first when it is
/// not there yet (the themes folder of a fresh install).
///
/// Done here and not with the opener plugin from the webview: that would
/// take a permission to open any path, programs included. This opens
/// folders only. Fails for a path that is empty, relative, or not a folder.
#[tauri::command(async)]
pub fn open_folder_abs(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let dir = checked_folder(&path)?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    if !dir.is_dir() {
        return Err(format!("Not a folder: {path}"));
    }
    app.opener()
        .open_path(path, None::<String>)
        .map_err(|e| e.to_string())
}

/// `path` as a folder path [`open_folder_abs`] accepts: not empty and absolute.
fn checked_folder(path: &str) -> Result<&Path, String> {
    let dir = Path::new(path);
    if path.trim().is_empty() || !dir.is_absolute() {
        return Err(format!("Not an absolute folder path: '{path}'"));
    }
    Ok(dir)
}

/// Lists file names in `dir` whose extension is in `exts` (case-insensitive).
/// Pass an empty `exts` to list every file. Non-existent dir → empty list.
#[tauri::command(async)]
pub fn list_dir_files_abs(dir: String, exts: Vec<String>) -> Result<Vec<String>, String> {
    let path = Path::new(&dir);
    if !path.exists() {
        return Ok(vec![]);
    }
    let lower: Vec<String> = exts.iter().map(|e| e.to_lowercase()).collect();
    let mut out = Vec::new();
    for entry in fs::read_dir(path).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if lower.is_empty() {
            out.push(name);
            continue;
        }
        let ext = Path::new(&name)
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if lower.contains(&ext) {
            out.push(name);
        }
    }
    out.sort();
    Ok(out)
}

const IMAGE_EXTS: &[&str] = &["gif", "webp", "png", "jpg", "jpeg"];

/// Absolute paths of image files (gif/webp/png/jpg/jpeg) in `dir`.
/// Direct children only. Missing dir → empty list.
#[tauri::command(async)]
pub fn list_image_files_abs(dir: String) -> Result<Vec<String>, String> {
    let path = Path::new(&dir);
    if !path.exists() {
        return Ok(vec![]);
    }
    let mut out = Vec::new();
    for entry in fs::read_dir(path).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let p = entry.path();
        let ext = p
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if !IMAGE_EXTS.contains(&ext.as_str()) {
            continue;
        }
        out.push(p.to_string_lossy().into_owned());
    }
    out.sort();
    Ok(out)
}

/// Copies `src` to an exact destination path (creates parent dirs).
#[tauri::command(async)]
pub fn copy_file_to_abs(src: String, dst: String) -> Result<String, String> {
    let src_path = PathBuf::from(&src);
    let dst_path = PathBuf::from(&dst);
    if let Some(parent) = dst_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::copy(&src_path, &dst_path).map_err(|e| e.to_string())?;
    Ok(dst_path.to_string_lossy().to_string())
}

/// Copies `src` into `dst_dir`, keeping the original file name.
/// Returns the destination absolute path.
#[tauri::command(async)]
pub fn copy_file_abs(src: String, dst_dir: String) -> Result<String, String> {
    let src_path = PathBuf::from(&src);
    let name = src_path
        .file_name()
        .ok_or_else(|| "source has no file name".to_string())?;
    fs::create_dir_all(&dst_dir).map_err(|e| e.to_string())?;
    let dst = Path::new(&dst_dir).join(name);
    fs::copy(&src_path, &dst).map_err(|e| e.to_string())?;
    Ok(dst.to_string_lossy().to_string())
}

/// Deletes a file if it exists. No error when already absent.
#[tauri::command(async)]
pub fn delete_file_abs(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if p.exists() {
        fs::remove_file(p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Deletes a directory recursively if it exists. No error when already absent.
#[tauri::command(async)]
pub fn delete_dir_abs(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if p.exists() {
        fs::remove_dir_all(p).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// One audio file found by `inspect_import_drop`: its path and its file name
/// (with extension).
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportAudioFile {
    pub path: String,
    pub file_name: String,
}

/// One immediate subfolder of a dropped folder, with the audio files found
/// below it at any depth, sorted by file name. A subfolder without audio gets
/// no group.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportFolderGroup {
    pub name: String,
    pub path: String,
    pub audio: Vec<ImportAudioFile>,
}

/// A dropped folder that holds audio: the files directly in it (`root_audio`,
/// `rootAudio` in JSON) and one group per subfolder.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportFolder {
    pub path: String,
    pub name: String,
    #[serde(rename = "rootAudio")]
    pub root_audio: Vec<ImportAudioFile>,
    pub groups: Vec<ImportFolderGroup>,
}

/// What `inspect_import_drop` found. `skipped` counts the dropped paths that
/// gave nothing: not there, a file of another type, or a folder without audio.
/// Non-audio files inside a folder are not counted.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportDropScan {
    pub files: Vec<ImportAudioFile>,
    pub folders: Vec<ImportFolder>,
    pub skipped: usize,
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

fn file_ext(path: &Path) -> String {
    path.extension()
        .map(|v| v.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

fn name_ext(path: &Path) -> String {
    file_name_string(path)
        .rsplit_once('.')
        .map(|(_, ext)| ext.trim().to_lowercase())
        .unwrap_or_default()
}

fn matches_ext(path: &Path, exts: &[String]) -> bool {
    let ext = file_ext(path);
    if !ext.is_empty() && exts.contains(&ext) {
        return true;
    }
    let from_name = name_ext(path);
    !from_name.is_empty() && exts.contains(&from_name)
}

fn normalize_import_path(raw: &str) -> PathBuf {
    let mut s = raw.trim().trim_matches('"').to_string();
    if let Some(rest) = s.strip_prefix("file:///") {
        s = rest.to_string();
    } else if let Some(rest) = s.strip_prefix("file://") {
        s = rest.to_string();
    }
    PathBuf::from(s)
}

/// Follows symlinks/reparse points. `file_type()` on the DirEntry itself
/// reports OneDrive placeholders and junctions as neither file nor dir.
fn meta_is_file(path: &Path) -> bool {
    fs::metadata(path).map(|m| m.is_file()).unwrap_or(false)
}

fn meta_is_dir(path: &Path) -> bool {
    fs::metadata(path).map(|m| m.is_dir()).unwrap_or(false)
}

fn file_name_string(path: &Path) -> String {
    path.file_name()
        .map(|v| v.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

fn to_audio(path: &Path) -> ImportAudioFile {
    ImportAudioFile {
        path: path.to_string_lossy().into_owned(),
        file_name: file_name_string(path),
    }
}

fn read_error(dir: &Path, e: std::io::Error) -> String {
    format!("Failed to read folder '{}': {}", dir.to_string_lossy(), e)
}

fn collect_audio_recursive(dir: &Path, exts: &[String]) -> Result<Vec<ImportAudioFile>, String> {
    let mut out = Vec::new();
    let mut queue = VecDeque::new();
    queue.push_back(dir.to_path_buf());
    while let Some(current) = queue.pop_front() {
        let entries = fs::read_dir(&current).map_err(|e| read_error(&current, e))?;
        let mut subdirs = Vec::new();
        for entry_res in entries {
            let entry = entry_res.map_err(|e| read_error(&current, e))?;
            let path = entry.path();
            if meta_is_file(&path) {
                if matches_ext(&path, exts) {
                    out.push(to_audio(&path));
                }
            } else if meta_is_dir(&path) {
                subdirs.push(path);
            }
        }
        subdirs.sort();
        queue.extend(subdirs);
    }
    out.sort_by_key(|a| a.file_name.to_lowercase());
    Ok(out)
}

fn scan_folder(dir: &Path, exts: &[String]) -> Result<Option<ImportFolder>, String> {
    let entries = fs::read_dir(dir).map_err(|e| read_error(dir, e))?;
    let mut root_audio = Vec::new();
    let mut subdirs = Vec::new();
    for entry_res in entries {
        let entry = entry_res.map_err(|e| read_error(dir, e))?;
        let path = entry.path();
        if meta_is_file(&path) {
            if matches_ext(&path, exts) {
                root_audio.push(to_audio(&path));
            }
        } else if meta_is_dir(&path) {
            subdirs.push(path);
        }
    }
    root_audio.sort_by_key(|a| a.file_name.to_lowercase());
    subdirs.sort();

    let mut groups = Vec::new();
    for sub in subdirs {
        let audio = collect_audio_recursive(&sub, exts)?;
        if audio.is_empty() {
            continue;
        }
        groups.push(ImportFolderGroup {
            name: file_name_string(&sub),
            path: sub.to_string_lossy().into_owned(),
            audio,
        });
    }

    if root_audio.is_empty() && groups.is_empty() {
        return Ok(None);
    }

    Ok(Some(ImportFolder {
        path: dir.to_string_lossy().into_owned(),
        name: file_name_string(dir),
        root_audio,
        groups,
    }))
}

/// Classify dropped/picked paths into loose audio files and folders
/// (root-level audio + one group per immediate subfolder, nested audio flattened).
#[tauri::command(async)]
pub fn inspect_import_drop(
    paths: Vec<String>,
    exts: Vec<String>,
) -> Result<ImportDropScan, String> {
    let exts = normalize_exts(exts);
    let mut files = Vec::new();
    let mut folders = Vec::new();
    let mut skipped = 0usize;

    for raw in paths {
        let path = normalize_import_path(&raw);
        let Ok(meta) = fs::metadata(&path) else {
            skipped += 1;
            continue;
        };
        if meta.is_file() {
            if matches_ext(&path, &exts) {
                files.push(to_audio(&path));
            } else {
                skipped += 1;
            }
        } else if meta.is_dir() {
            match scan_folder(&path, &exts)? {
                Some(folder) => folders.push(folder),
                None => skipped += 1,
            }
        } else {
            skipped += 1;
        }
    }

    Ok(ImportDropScan {
        files,
        folders,
        skipped,
    })
}

/// `path_exists_abs` for a whole list in one call: one answer per path, in the
/// order given. The frontend checks every sound of a board with it to find the
/// ones whose file is gone.
#[tauri::command(async)]
pub fn paths_exist_abs(paths: Vec<String>) -> Vec<bool> {
    paths.into_iter().map(|p| Path::new(&p).exists()).collect()
}

/// Size in bytes and modification time of one sound file. `mtime` is in
/// milliseconds since the Unix epoch, 0 when the file system gives none.
#[derive(Serialize)]
pub struct SoundFileMeta {
    pub path: String,
    pub size: u64,
    pub mtime: u64,
}

/// Cheap `stat` for board sort (size + mtime). Missing files are omitted.
#[tauri::command(async)]
pub fn get_sound_file_meta(paths: Vec<String>) -> Vec<SoundFileMeta> {
    let mut out = Vec::with_capacity(paths.len());
    for path in paths {
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        let size = meta.len();
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        out.push(SoundFileMeta { path, size, mtime });
    }
    out
}

/// Every place `find_files_by_names` found one file name. `name` is spelled as
/// on disk, which may differ in case from the name that was asked for.
#[derive(Serialize)]
pub struct FileNameMatch {
    pub name: String,
    pub paths: Vec<String>,
}

/// BFS scan of `roots` up to `max_depth` for files whose basename is in `names`.
#[tauri::command(async)]
pub fn find_files_by_names(
    roots: Vec<String>,
    names: Vec<String>,
    max_depth: usize,
) -> Result<Vec<FileNameMatch>, String> {
    use std::collections::HashMap;
    let wanted: std::collections::HashSet<String> =
        names.iter().map(|n| n.to_lowercase()).collect();
    let mut found: HashMap<String, Vec<String>> = HashMap::new();

    for root in roots {
        let root_path = PathBuf::from(&root);
        if !root_path.exists() {
            continue;
        }
        let mut queue: VecDeque<(PathBuf, usize)> = VecDeque::new();
        queue.push_back((root_path, 0));
        while let Some((dir, depth)) = queue.pop_front() {
            let entries = match fs::read_dir(&dir) {
                Ok(e) => e,
                Err(_) => continue,
            };
            for entry_res in entries {
                let Ok(entry) = entry_res else { continue };
                let path = entry.path();
                let Ok(ty) = entry.file_type() else { continue };
                if ty.is_file() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if wanted.contains(&name.to_lowercase()) {
                        found
                            .entry(name)
                            .or_default()
                            .push(path.to_string_lossy().to_string());
                    }
                } else if ty.is_dir() && depth < max_depth {
                    queue.push_back((path, depth + 1));
                }
            }
        }
    }

    Ok(found
        .into_iter()
        .map(|(name, paths)| FileNameMatch { name, paths })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::{
        checked_folder, copy_file_to_abs, inspect_import_drop, list_image_files_abs,
        ImportAudioFile, ImportDropScan, ImportFolder,
    };
    use std::fs;

    #[test]
    fn only_an_absolute_path_is_taken_as_a_folder_to_open() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_string_lossy().into_owned();
        assert_eq!(checked_folder(&path).unwrap(), dir.path());
        // An unset folder setting arrives as an empty string.
        assert!(checked_folder("").is_err());
        assert!(checked_folder("   ").is_err());
        assert!(checked_folder("themes").is_err());
        assert!(checked_folder("../themes").is_err());
    }

    fn write_bytes(path: &std::path::Path, bytes: &[u8]) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, bytes).unwrap();
    }

    #[test]
    fn inspect_import_drop_splits_files_and_flattens_nested_groups() {
        let root = std::env::temp_dir().join(format!("sn-import-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        write_bytes(&root.join("loose.mp3"), b"mp3");
        write_bytes(&root.join("skip.txt"), b"nope");
        let folder = root.join("Board");
        write_bytes(&folder.join("root.wav"), b"wav");
        fs::create_dir_all(folder.join("empty")).unwrap();
        write_bytes(&folder.join("Sub").join("nested.ogg"), b"ogg");
        write_bytes(&folder.join("Sub").join("deep").join("deep.mp3"), b"mp3");

        let scan = inspect_import_drop(
            vec![
                root.join("loose.mp3").to_string_lossy().into_owned(),
                root.join("skip.txt").to_string_lossy().into_owned(),
                folder.to_string_lossy().into_owned(),
            ],
            vec!["mp3".into(), "wav".into(), "ogg".into()],
        )
        .unwrap();
        let _ = fs::remove_dir_all(&root);

        assert_eq!(scan.files.len(), 1);
        assert!(scan.files[0].file_name.eq_ignore_ascii_case("loose.mp3"));
        assert_eq!(scan.skipped, 1);
        assert_eq!(scan.folders.len(), 1);
        assert_eq!(scan.folders[0].name, "Board");
        assert_eq!(scan.folders[0].root_audio.len(), 1);
        assert_eq!(scan.folders[0].groups.len(), 1);
        assert_eq!(scan.folders[0].groups[0].name, "Sub");
        assert_eq!(scan.folders[0].groups[0].audio.len(), 2);
    }

    #[test]
    fn inspect_import_drop_empty_folder_counts_as_skipped() {
        let dir = std::env::temp_dir().join(format!("sn-import-empty-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let scan =
            inspect_import_drop(vec![dir.to_string_lossy().into_owned()], vec!["mp3".into()])
                .unwrap();
        let _ = fs::remove_dir_all(&dir);
        assert!(scan.files.is_empty());
        assert!(scan.folders.is_empty());
        assert_eq!(scan.skipped, 1);
    }

    #[test]
    fn inspect_import_drop_root_wav_folder_is_not_skipped() {
        let dir = std::env::temp_dir().join(format!("sn-import-rootwav-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        write_bytes(&dir.join("clip.wav"), b"wav");
        let scan =
            inspect_import_drop(vec![dir.to_string_lossy().into_owned()], vec!["wav".into()])
                .unwrap();
        let _ = fs::remove_dir_all(&dir);
        assert!(scan.files.is_empty());
        assert_eq!(scan.folders.len(), 1);
        assert_eq!(scan.folders[0].root_audio.len(), 1);
        assert!(scan.folders[0].root_audio[0]
            .file_name
            .eq_ignore_ascii_case("clip.wav"));
        assert_eq!(scan.skipped, 0);
    }

    #[test]
    fn import_folder_json_should_use_root_audio_camel_case() {
        let scan = ImportDropScan {
            files: vec![],
            folders: vec![ImportFolder {
                path: "/tmp/board".into(),
                name: "board".into(),
                root_audio: vec![ImportAudioFile {
                    path: "/tmp/board/a.mp3".into(),
                    file_name: "a.mp3".into(),
                }],
                groups: vec![],
            }],
            skipped: 0,
        };
        let json = serde_json::to_value(&scan).unwrap();
        let folder = &json["folders"][0];
        assert!(folder.get("rootAudio").is_some());
        assert!(folder.get("root_audio").is_none());
        assert_eq!(folder["rootAudio"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn inspect_import_drop_empty_exts_still_finds_root_mp3() {
        let dir = std::env::temp_dir().join(format!("sn-import-defext-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        write_bytes(&dir.join("hit.mp3"), b"mp3");
        let scan = inspect_import_drop(vec![dir.to_string_lossy().into_owned()], vec![]).unwrap();
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(scan.folders.len(), 1);
        assert_eq!(scan.folders[0].root_audio.len(), 1);
    }

    #[test]
    fn list_image_files_abs_returns_matching_full_paths() {
        let dir = std::env::temp_dir().join(format!("sn-img-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("a.gif"), b"GIF89a").unwrap();
        fs::write(dir.join("b.txt"), b"nope").unwrap();
        fs::write(dir.join("c.PNG"), b"png").unwrap();
        let listed = list_image_files_abs(dir.to_string_lossy().into_owned()).unwrap();
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(listed.len(), 2);
        let lower: Vec<String> = listed
            .iter()
            .map(|p| p.replace('\\', "/").to_lowercase())
            .collect();
        assert!(lower.iter().any(|p| p.ends_with("/a.gif")));
        assert!(lower.iter().any(|p| p.ends_with("/c.png")));
    }

    #[test]
    fn list_image_files_abs_missing_dir_is_empty() {
        let listed =
            list_image_files_abs(String::from("/this/path/does/not/exist-sn-test")).unwrap();
        assert!(listed.is_empty());
    }

    #[test]
    fn copy_file_to_abs_roundtrip_overwrites_destination() {
        let dir = std::env::temp_dir().join(format!("sn-copy-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let src = dir.join("src.bin");
        let dst = dir.join("nested").join("dst.bin");
        fs::write(&src, b"one").unwrap();
        let written = copy_file_to_abs(
            src.to_string_lossy().into_owned(),
            dst.to_string_lossy().into_owned(),
        )
        .unwrap();
        assert_eq!(fs::read(&written).unwrap(), b"one");
        fs::write(&src, b"two").unwrap();
        copy_file_to_abs(
            src.to_string_lossy().into_owned(),
            dst.to_string_lossy().into_owned(),
        )
        .unwrap();
        assert_eq!(fs::read(&dst).unwrap(), b"two");
        let _ = fs::remove_dir_all(&dir);
    }
}
