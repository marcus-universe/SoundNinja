//! Where the BS-RoFormer model is kept, and its download.

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager};

use super::{MODEL, MODEL_FILENAME};

static CANCEL: AtomicBool = AtomicBool::new(false);

/// Ask a running [`download_model`] to stop. It notices before its next read
/// from the network, deletes the partial file and returns `Err("cancelled")`.
/// With no download running this has no effect: the next one clears the flag
/// when it starts.
pub fn cancel_download() {
    CANCEL.store(true, Ordering::SeqCst);
}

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

/// Whether the model looks installed, by the size of the file.
pub fn model_ready(app: &AppHandle) -> bool {
    model_file_path(app).is_ok_and(|path| MODEL.is_ready(&path))
}

/// Downloads the model unless it is installed.
/// Emits `stems_progress` / `stems_model_progress` on `app`.
pub fn download_model(app: &AppHandle) -> Result<(), String> {
    CANCEL.store(false, Ordering::SeqCst);
    MODEL.download(&model_file_path(app)?, &CANCEL, |pct| {
        let message = if pct < 100.0 {
            "Downloading BS-RoFormer model…"
        } else {
            "Model ready"
        };
        emit(app, "download", pct, message);
        let _ = app.emit("stems_model_progress", pct);
    })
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
    #[test]
    fn the_model_is_pinned_to_one_revision_and_one_checksum() {
        crate::modelfile::assert_pinned(&super::MODEL);
    }
}
