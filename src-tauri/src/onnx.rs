//! ONNX Runtime, the library stem separation and Moonshine run on.
//!
//! It is a file of its own beside the app (`scripts/onnxruntime.mjs`), loaded
//! when it is first needed. Left to itself the `ort` crate looks for one on
//! the system and ends the whole app when there is none, so everything that
//! uses `ort` calls [`ready`] first.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[cfg(target_os = "windows")]
const FILE: &str = "onnxruntime.dll";
#[cfg(target_os = "macos")]
const FILE: &str = "libonnxruntime.dylib";
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
const FILE: &str = "libonnxruntime.so";

/// Proof that the library is loaded. What makes the first call into `ort`
/// takes one, so that it cannot be written in front of [`ready`].
#[derive(Clone, Copy)]
pub struct Loaded(());

static LOADED: Mutex<bool> = Mutex::new(false);

/// Loads the library unless it is loaded. `ORT_DYLIB_PATH` names another one,
/// for builds that do not bring one along.
pub fn ready(app: &AppHandle) -> Result<Loaded, String> {
    let path = match std::env::var_os("ORT_DYLIB_PATH").filter(|path| !path.is_empty()) {
        Some(path) => PathBuf::from(path),
        None => app
            .path()
            .resource_dir()
            .map_err(|e| e.to_string())?
            .join("onnxruntime")
            .join(FILE),
    };
    load(&path)
}

/// Loads the library from `path`. Does nothing when one is loaded already.
pub fn load(path: &Path) -> Result<Loaded, String> {
    let mut loaded = LOADED.lock().map_err(|e| e.to_string())?;
    if *loaded {
        return Ok(Loaded(()));
    }
    if !path.is_file() {
        return Err(format!("ONNX Runtime is missing: {}", path.display()));
    }
    ort::init_from(path)
        .map_err(|e| format!("ONNX Runtime could not be loaded: {e}"))?
        .commit();
    *loaded = true;
    Ok(Loaded(()))
}

#[cfg(test)]
mod tests {
    use super::load;

    #[test]
    fn a_library_that_is_missing_or_none_is_an_error_not_a_crash() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(super::FILE);
        assert!(load(&path).err().unwrap().contains("missing"));
        std::fs::write(&path, b"not a library").unwrap();
        assert!(load(&path).err().unwrap().contains("could not be loaded"));
    }
}
