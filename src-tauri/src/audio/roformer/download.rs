//! Download + verify BS-RoFormer ONNX into app data.

use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager};

static CANCEL: AtomicBool = AtomicBool::new(false);

/// Ask a running [`download_model`] to stop. It notices before its next read
/// from the network, deletes the partial file and returns `Err("cancelled")`.
/// With no download running this has no effect: the next one clears the flag
/// when it starts.
pub fn cancel_download() {
    CANCEL.store(true, Ordering::SeqCst);
}

/// Lower-case hex of a digest. sha2 0.11 hands back a plain byte array that
/// no longer formats itself with `{:x}`.
fn to_hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        // Writing to a `String` cannot fail.
        let _ = write!(out, "{byte:02x}");
    }
    out
}

use super::{MODEL_BYTES, MODEL_FILENAME, MODEL_SHA256, MODEL_URL};

/// Folder the model is kept in: `models/bs_roformer` in the app data dir.
/// Created when missing. `Err` when the app data dir cannot be resolved or
/// the folder cannot be created.
pub fn model_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("models")
        .join("bs_roformer");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Path of the model file inside [`model_dir`], which this creates as well.
/// Says nothing about whether the file is there; that is [`model_ready`].
pub fn model_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(model_dir(app)?.join(MODEL_FILENAME))
}

/// Whether the model looks installed: a file of exactly [`MODEL_BYTES`] at
/// [`model_file_path`]. Only the size is looked at. That it is the published
/// file is checked by [`read_verified_model`] when the model is loaded.
pub fn model_ready(app: &AppHandle) -> bool {
    let Ok(path) = model_file_path(app) else {
        return false;
    };
    file_looks_ready(&path)
}

/// Whether a file of the model's size is there. Asked often (the settings
/// page, every split), so it does not read the file; see [`read_verified_model`].
fn file_looks_ready(path: &Path) -> bool {
    has_size(path, MODEL_BYTES)
}

fn has_size(path: &Path, bytes: u64) -> bool {
    fs::metadata(path).is_ok_and(|meta| meta.is_file() && meta.len() == bytes)
}

/// Reads the installed model for ONNX Runtime and makes sure it is the
/// published one. A file that is not (cut short, damaged on disk, put there
/// by something else) is removed, so the next split downloads it again.
///
/// The bytes that were checked are the bytes that get loaded: checking the
/// file and then having the runtime open it again would leave a moment in
/// which it can be swapped.
///
/// Reads the whole file, about half a second. The model is loaded once per
/// run of the app, so that is paid once.
pub fn read_verified_model(path: &Path) -> Result<Vec<u8>, String> {
    read_verified(path, MODEL_SHA256)
}

fn read_verified(path: &Path, expected_hex: &str) -> Result<Vec<u8>, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    if to_hex(&Sha256::digest(&bytes)).eq_ignore_ascii_case(expected_hex) {
        return Ok(bytes);
    }
    let _ = fs::remove_file(path);
    Err("The stem separation model on disk is damaged. It was removed; start again to download it."
        .into())
}

/// What a finished download has to be before it becomes the model file.
fn check_download(bytes: u64, sha256_hex: &str) -> Result<(), String> {
    if bytes != MODEL_BYTES {
        return Err(format!(
            "The download is incomplete ({bytes} of {MODEL_BYTES} bytes). Check the network and try again."
        ));
    }
    if !sha256_hex.eq_ignore_ascii_case(MODEL_SHA256) {
        return Err("The downloaded file is not the published model (checksum mismatch).".into());
    }
    Ok(())
}

/// Stream-download model to `.part`, verify, rename into place.
/// Emits `stems_progress` / `stems_model_progress` on `app`.
pub fn download_model(app: &AppHandle) -> Result<(), String> {
    CANCEL.store(false, Ordering::SeqCst);
    let dest = model_file_path(app)?;
    if file_looks_ready(&dest) {
        emit(app, "download", 100.0, "Model ready");
        let _ = app.emit("stems_model_progress", 100.0f32);
        return Ok(());
    }

    let part = dest.with_extension("onnx.part");
    if part.exists() {
        let _ = fs::remove_file(&part);
    }

    emit(app, "download", 0.0, "Downloading BS-RoFormer model…");
    let _ = app.emit("stems_model_progress", 0.0f32);

    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(60 * 30))
        .build()
        .map_err(|e| e.to_string())?;

    let mut resp = client
        .get(MODEL_URL)
        .header("User-Agent", "SoundNinja/stems")
        .send()
        .map_err(|e| format!("Download request failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Download failed: HTTP {}", resp.status()));
    }

    let total = resp.content_length().unwrap_or(0);
    let mut file = File::create(&part).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut downloaded: u64 = 0;
    let mut buf = [0u8; 1024 * 64];

    loop {
        if CANCEL.load(Ordering::SeqCst) {
            drop(file);
            let _ = fs::remove_file(&part);
            return Err("cancelled".into());
        }
        let n = resp.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        hasher.update(&buf[..n]);
        downloaded += n as u64;
        let pct = if total > 0 {
            (downloaded as f32 / total as f32) * 100.0
        } else {
            0.0
        };
        emit(
            app,
            "download",
            pct,
            &format!("Downloading model… {downloaded}/{total}"),
        );
        let _ = app.emit("stems_model_progress", pct);
    }
    file.flush().map_err(|e| e.to_string())?;
    // On disk before it takes the model's name: a file of the right size with
    // holes in it would only be found out when the model is loaded.
    file.sync_all().map_err(|e| e.to_string())?;
    drop(file);

    if let Err(e) = check_download(downloaded, &to_hex(&hasher.finalize())) {
        let _ = fs::remove_file(&part);
        return Err(e);
    }

    if dest.exists() {
        let _ = fs::remove_file(&dest);
    }
    fs::rename(&part, &dest).map_err(|e| e.to_string())?;
    emit(app, "download", 100.0, "Model ready");
    let _ = app.emit("stems_model_progress", 100.0f32);
    Ok(())
}

fn emit(app: &AppHandle, stage: &str, percent: f32, message: &str) {
    #[derive(Clone, serde::Serialize)]
    struct Progress {
        stage: String,
        percent: f32,
        message: String,
    }
    let _ = app.emit(
        "stems_progress",
        Progress {
            stage: stage.to_string(),
            percent,
            message: message.to_string(),
        },
    );
}

#[cfg(test)]
mod tests {
    use super::{check_download, has_size, read_verified, to_hex};
    use crate::audio::roformer::{MODEL_BYTES, MODEL_SHA256, MODEL_URL};
    use sha2::{Digest, Sha256};

    #[test]
    fn the_model_is_pinned_to_one_revision_and_one_checksum() {
        assert_eq!(MODEL_SHA256.len(), 64);
        assert!(MODEL_SHA256.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
        // A branch name can be pointed at another file; a commit cannot.
        let revision = MODEL_URL.split("/resolve/").nth(1).and_then(|rest| rest.split('/').next());
        let revision = revision.expect("a resolve URL");
        assert_eq!(revision.len(), 40, "{revision}");
        assert!(revision.bytes().all(|b| b.is_ascii_hexdigit()), "{revision}");
    }

    #[test]
    fn a_download_must_have_the_exact_size_and_checksum() {
        assert_eq!(check_download(MODEL_BYTES, MODEL_SHA256), Ok(()));
        assert_eq!(check_download(MODEL_BYTES, &MODEL_SHA256.to_uppercase()), Ok(()));
        assert!(check_download(MODEL_BYTES - 1, MODEL_SHA256).is_err());
        assert!(check_download(MODEL_BYTES, &"0".repeat(64)).is_err());
        assert!(check_download(MODEL_BYTES, "").is_err());
    }

    #[test]
    fn installed_means_a_file_of_exactly_the_models_size() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("m.bin");
        assert!(!has_size(&path, 4));
        std::fs::write(&path, b"abc").unwrap();
        assert!(!has_size(&path, 4));
        std::fs::write(&path, b"abcd").unwrap();
        assert!(has_size(&path, 4));
        assert!(!has_size(dir.path(), 4));
    }

    #[test]
    fn a_model_file_that_is_not_the_published_one_is_removed() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("m.bin");
        std::fs::write(&path, b"soundninja-model").unwrap();
        let hex = to_hex(&Sha256::digest(b"soundninja-model"));
        // What is handed on is what was checked.
        assert_eq!(read_verified(&path, &hex), Ok(b"soundninja-model".to_vec()));
        assert!(path.exists());

        std::fs::write(&path, b"soundninja-mOdel").unwrap();
        assert!(read_verified(&path, &hex).is_err());
        assert!(!path.exists(), "the damaged file would be loaded on the next try");
    }
}
