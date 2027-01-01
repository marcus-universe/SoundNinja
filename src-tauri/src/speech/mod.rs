//! Speech input for the search field: a few seconds from the microphone go
//! through a speech model on this machine and come back as text. Nothing is
//! sent anywhere.
//!
//! There are two engines, [`whisper`] and [`moonshine`], and a few models to
//! choose from ([`models`]). They need the `speech` feature. Without it the
//! commands are there all the same and [`get_speech_status`] answers
//! `available: false`.

mod models;
mod moonshine_files;

#[cfg(feature = "speech")]
mod engine;
#[cfg(feature = "speech")]
mod moonshine;
#[cfg(feature = "speech")]
mod whisper;

use models::{Kind, KINDS};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager};

use crate::modelfile;
use crate::task::run_blocking;

static CANCEL_DOWNLOAD: AtomicBool = AtomicBool::new(false);
/// One [`speech_listen`] at a time. One that was cancelled returns at once.
static BUSY: AtomicBool = AtomicBool::new(false);
/// The user has finished speaking: use what there is.
static STOP: AtomicBool = AtomicBool::new(false);
/// The user has changed their mind: throw it away.
static CANCEL: AtomicBool = AtomicBool::new(false);

const UNAVAILABLE: &str = "SPEECH_UNAVAILABLE: this build has no speech engine.";

/// What the frontend needs to decide whether to show the microphone button,
/// and which models it can offer.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechStatus {
    /// This build has the engines and this CPU can run them.
    pub available: bool,
    pub models: Vec<SpeechModel>,
}

/// One model, seen from one language of the app.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechModel {
    pub id: &'static str,
    pub label: &'static str,
    pub page_url: &'static str,
    /// Whether it knows the language.
    pub speaks: bool,
    /// The one to suggest for the language.
    pub recommended: bool,
    /// Whether it is downloaded for the language.
    pub ready: bool,
    /// Size of the download for the language.
    pub bytes: u64,
}

/// Whether the CPU has what the engine is built for (`.cargo/config.toml`).
/// Without this question an older one would end the whole app.
fn cpu_can() -> bool {
    #[cfg(target_arch = "x86_64")]
    {
        std::arch::is_x86_feature_detected!("sse4.2")
            && std::arch::is_x86_feature_detected!("avx2")
            && std::arch::is_x86_feature_detected!("bmi2")
            && std::arch::is_x86_feature_detected!("fma")
            && std::arch::is_x86_feature_detected!("f16c")
    }
    #[cfg(not(target_arch = "x86_64"))]
    {
        true
    }
}

/// Whether this build has the engines and this computer can run them.
pub(crate) fn available() -> bool {
    cfg!(feature = "speech") && cpu_can()
}

/// The files of a model for a locale and where they belong below `models`, for
/// the installer. None when there is no such model or it does not know the
/// language.
pub(crate) fn files_of(
    id: &str,
    models: &std::path::Path,
    locale: &str,
) -> Vec<(&'static modelfile::ModelFile, PathBuf)> {
    match Kind::from_id(id) {
        Some(kind) => kind.installed(models, locale),
        None => Vec::new(),
    }
}

/// The folder all models are in.
fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("models"))
}

fn kind(id: &str) -> Result<Kind, String> {
    Kind::from_id(id).ok_or_else(|| format!("There is no speech model {id}"))
}

/// The engines and their models for a locale of the app, looked up anew on
/// every call.
#[tauri::command(async)]
pub fn get_speech_status(app: AppHandle, language: String) -> SpeechStatus {
    let dir = models_dir(&app).ok();
    let recommended = models::recommended(&language);
    SpeechStatus {
        available: available(),
        models: KINDS
            .into_iter()
            .map(|kind| SpeechModel {
                id: kind.id(),
                label: kind.label(),
                page_url: kind.page(),
                speaks: !kind.files(&language).is_empty(),
                recommended: kind == recommended,
                ready: dir
                    .as_ref()
                    .is_some_and(|dir| kind.is_ready(dir, &language)),
                bytes: kind.files(&language).iter().map(|file| file.bytes).sum(),
            })
            .collect(),
    }
}

/// Downloads a model for a locale unless it is there. Progress goes out as the
/// event `speech_model_progress` (percent). Fails with `cancelled` after
/// [`cancel_speech_model_download`].
#[tauri::command]
pub async fn ensure_speech_model(
    app: AppHandle,
    model: String,
    language: String,
) -> Result<(), String> {
    if !available() {
        return Err(UNAVAILABLE.into());
    }
    run_blocking(move || {
        let files = kind(&model)?.installed(&models_dir(&app)?, &language);
        if files.is_empty() {
            return Err(format!("{model} does not know the language {language}"));
        }
        CANCEL_DOWNLOAD.store(false, Ordering::SeqCst);
        let mut told = -1.0f32;
        modelfile::download_all(&files, &CANCEL_DOWNLOAD, |pct| {
            if pct - told >= 0.5 || pct >= 100.0 {
                told = pct;
                let _ = app.emit("speech_model_progress", pct);
            }
        })
    })
    .await
}

/// Stops a running model download. Without one this does nothing.
#[tauri::command]
pub fn cancel_speech_model_download() {
    CANCEL_DOWNLOAD.store(true, Ordering::SeqCst);
}

/// Deletes a downloaded model, in all its languages.
#[tauri::command(async)]
pub fn remove_speech_model(app: AppHandle, model: String) -> Result<(), String> {
    let dir = models_dir(&app)?.join(kind(&model)?.folder());
    if dir.exists() {
        std::fs::remove_dir_all(dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Ends a running [`speech_listen`]: with `cancel` it returns an empty text,
/// otherwise the text of what was said so far.
#[tauri::command]
pub fn speech_stop(cancel: bool) {
    if cancel {
        CANCEL.store(true, Ordering::SeqCst);
    }
    STOP.store(true, Ordering::SeqCst);
}

/// Records from a microphone until the speaker pauses, and returns the text.
///
/// Empty when nothing was said or [`speech_stop`] cancelled it. `model` is the
/// id of one that is downloaded, `language` a locale of the app (`de`,
/// `zh-Hans`). `hints` are words that are likely to be said, the most likely
/// first: names of sounds are rarely words a model would guess on its own.
///
/// Events: `record_level` as in any recording, and `speech_thinking` when the
/// recording is over and the text is being worked out.
#[tauri::command]
pub async fn speech_listen(
    app: AppHandle,
    device_name: String,
    host_name: Option<String>,
    model: String,
    language: String,
    hints: Vec<String>,
) -> Result<String, String> {
    if !available() {
        return Err(UNAVAILABLE.into());
    }
    run_blocking(move || {
        let kind = kind(&model)?;
        // One that was cancelled a moment ago is closing its microphone.
        let patience = std::time::Instant::now();
        while BUSY.swap(true, Ordering::SeqCst) {
            if patience.elapsed() > std::time::Duration::from_secs(2) {
                return Err("Already listening".into());
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        struct ClearBusy;
        impl Drop for ClearBusy {
            fn drop(&mut self) {
                BUSY.store(false, Ordering::SeqCst);
            }
        }
        let _clear = ClearBusy;
        STOP.store(false, Ordering::SeqCst);
        CANCEL.store(false, Ordering::SeqCst);
        listen(app, device_name, host_name, kind, &language, &hints)
    })
    .await
}

#[cfg(feature = "speech")]
use engine::listen;

#[cfg(not(feature = "speech"))]
fn listen(
    _app: AppHandle,
    _device_name: String,
    _host_name: Option<String>,
    _kind: Kind,
    _language: &str,
    _hints: &[String],
) -> Result<String, String> {
    Err(UNAVAILABLE.into())
}
