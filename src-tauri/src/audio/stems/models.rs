//! The models stem separation can work with, where they are kept and their
//! download. In every build, so that one without the engine can still tell
//! what is installed.

use crate::modelfile::ModelFile;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Manager};

/// A model the user can choose. Its id is what the settings, the installer
/// and `--install-models` call it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Model {
    /// Finds the voice best and takes seconds for each second of audio.
    Roformer,
    /// Faster than the audio plays, on any processor.
    Demucs,
}

/// Architecture: lucidrains/BS-RoFormer (MIT). Weights: viperx
/// `ep_317_sdr_12.9755`, with 8 bit numbers, exported by xycld.
static ROFORMER: ModelFile = ModelFile {
    url: "https://huggingface.co/xycld/BS-RoFormer-ONNX/resolve/f020228f4d25616c8ff4146c339c33687c0be43f/bs_roformer_ep317_sdr12.9755_quantized_uint8.onnx",
    bytes: 165_858_657,
    sha256: "b86b6224ff34d6d34c2530e0d41495b6a2c12db46acc1a7a5c7f64d2352807e9",
};

/// Hybrid Transformer Demucs by Meta (code MIT): the one of the four
/// fine-tuned networks (`htdemucs_ft`) that was tuned for vocals, exported by
/// HRSadeghi.
static DEMUCS: ModelFile = ModelFile {
    url: "https://huggingface.co/HRSadeghi/demucs-onnx/resolve/9128f6ee0f1b8e333b5b8d12613aefb3bebc249a/htdemucs_ft_3.onnx",
    bytes: 168_683_222,
    sha256: "31baa94de72168b84feba38dbae38c99ac6c3877c4184e5892c837a4ea76f4e5",
};

impl Model {
    /// The one to suggest comes first.
    pub const ALL: [Self; 2] = [Self::Roformer, Self::Demucs];

    pub fn id(self) -> &'static str {
        match self {
            Self::Roformer => "bs-roformer",
            Self::Demucs => "demucs",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|model| model.id() == id)
    }

    /// What its makers call it.
    pub fn label(self) -> &'static str {
        match self {
            Self::Roformer => "BS-RoFormer",
            Self::Demucs => "Demucs v4",
        }
    }

    /// Where to read about it, with its terms of use.
    pub fn page(self) -> &'static str {
        let url = self.file().url;
        url.split("/resolve/").next().unwrap_or(url)
    }

    pub fn file(self) -> &'static ModelFile {
        match self {
            Self::Roformer => &ROFORMER,
            Self::Demucs => &DEMUCS,
        }
    }

    /// Where its file is inside `models`, the folder for all models.
    pub fn path(self, models: &Path) -> PathBuf {
        let folder = match self {
            Self::Roformer => "bs_roformer",
            Self::Demucs => "demucs",
        };
        models.join(folder).join(self.file().name())
    }

    /// Whether it looks installed, by the size of the file.
    pub fn is_ready(self, models: &Path) -> bool {
        self.file().is_ready(&self.path(models))
    }
}

/// The folder for the models of every kind, in the app data folder.
pub fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(data.join("models"))
}

static CANCEL: AtomicBool = AtomicBool::new(false);

/// Ask a running [`download`] to stop. It notices before its next read from
/// the network, deletes the partial file and fails with `cancelled`. With no
/// download running this has no effect: the next one clears the flag when it
/// starts.
pub fn cancel_download() {
    CANCEL.store(true, Ordering::SeqCst);
}

/// Downloads `model` unless it is installed. `progress` gets percent.
pub fn download(model: Model, models: &Path, progress: impl FnMut(f32)) -> Result<(), String> {
    CANCEL.store(false, Ordering::SeqCst);
    let files = [(model.file(), model.path(models))];
    crate::modelfile::download_all(&files, &CANCEL, progress)
}

/// Deletes the file of `model` and what was noted about it.
pub fn remove(model: Model, models: &Path) -> Result<(), String> {
    match fs::remove_dir_all(model.path(models).with_file_name("")) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_model_is_pinned_to_one_revision_and_one_checksum() {
        for model in Model::ALL {
            crate::modelfile::assert_pinned(model.file());
            assert_eq!(Model::from_id(model.id()), Some(model));
            assert!(model.page().starts_with("https://huggingface.co/"));
            assert!(!model.page().contains("resolve"));
        }
        assert_eq!(Model::from_id("spleeter"), None);
    }

    #[test]
    fn removing_one_model_leaves_the_other() {
        let dir = tempfile::tempdir().unwrap();
        for model in Model::ALL {
            let path = model.path(dir.path());
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            let file = fs::File::create(path).unwrap();
            file.set_len(model.file().bytes).unwrap();
            assert!(model.is_ready(dir.path()));
        }
        remove(Model::Demucs, dir.path()).unwrap();
        assert!(!Model::Demucs.is_ready(dir.path()));
        assert!(Model::Roformer.is_ready(dir.path()));
        // One that is not there is as good as removed.
        remove(Model::Demucs, dir.path()).unwrap();
    }
}
