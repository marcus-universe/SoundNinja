//! BS-RoFormer stem separation (ONNX Runtime + host STFT).
//! Model downloads on first use into `{app_data}/models/bs_roformer/`.

use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

use super::dsp::SessionInfo;

/// Id of the model weights, sent to the frontend as `modelName` of
/// [`StemsStatus`]. It lives here because `roformer` only exists with the
/// `stems` feature and the status is sent by every build.
pub const STEMS_MODEL_NAME: &str = "bs_roformer_ep317_sdr12.9755";
/// Page of the model repository, sent to the frontend as `modelPageUrl`.
pub const STEMS_MODEL_PAGE: &str = "https://huggingface.co/xycld/BS-RoFormer-ONNX";
/// Name of the model for people to read, sent to the frontend as
/// `modelLabel`.
pub const STEMS_MODEL_LABEL: &str = "BS-RoFormer (ep317, SDR 12.98)";
/// Size of the download for people to read, sent to the frontend as
/// `modelSizeHint`. The exact size is [`STEMS_MODEL_BYTES`].
pub const STEMS_MODEL_SIZE: &str = "~158 MB";
/// Exact size of the model file. Enough to tell whether it is installed
/// without reading 158 MB; that it is the right file is what its checksum
/// says, which is checked when it is loaded.
pub const STEMS_MODEL_BYTES: u64 = 165_858_657;

#[cfg(feature = "stems")]
use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(feature = "stems")]
static BUSY: AtomicBool = AtomicBool::new(false);

/// What the frontend needs to decide whether stem separation can run, and
/// whether to offer the model download. Returned by [`get_stems_status`].
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StemsStatus {
    /// True when this binary was compiled with `--features stems`.
    pub available: bool,
    /// True when the ONNX model file is present and looks valid.
    pub model_ready: bool,
    /// Installer checkbox (Windows) or pending first-run ask.
    pub install_intent: bool,
    /// True when the UI may auto-prompt for download.
    pub can_prompt: bool,
    /// True after the user has been asked (declined or accepted).
    pub has_been_asked: bool,
    pub model_name: String,
    pub model_label: String,
    pub model_page_url: String,
    pub model_size_hint: String,
}

fn asked_marker_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("models")
        .join("bs_roformer");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("stems-asked"))
}

fn has_been_asked(app: &AppHandle) -> bool {
    asked_marker_path(app).map(|p| p.exists()).unwrap_or(false)
}

fn mark_asked(app: &AppHandle) -> Result<(), String> {
    let path = asked_marker_path(app)?;
    fs::write(path, b"1").map_err(|e| e.to_string())
}

/// Windows: HKCU\Software\com.soundninja.dev\WantStemsModel = 1
fn read_windows_install_intent() -> bool {
    #[cfg(target_os = "windows")]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok(key) = hkcu.open_subkey("Software\\com.soundninja.dev") {
            if let Ok(v) = key.get_value::<u32, _>("WantStemsModel") {
                return v != 0;
            }
            if let Ok(v) = key.get_value::<String, _>("WantStemsModel") {
                return v == "1" || v.eq_ignore_ascii_case("true");
            }
        }
        false
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

fn clear_windows_install_intent() {
    #[cfg(target_os = "windows")]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok(key) =
            hkcu.open_subkey_with_flags("Software\\com.soundninja.dev", winreg::enums::KEY_WRITE)
        {
            let _ = key.delete_value("WantStemsModel");
            let _ = key.set_value("WantStemsModel", &0u32);
        }
    }
}

fn model_ready_status(app: &AppHandle) -> bool {
    #[cfg(feature = "stems")]
    {
        crate::audio::roformer::model_ready(app)
    }
    #[cfg(not(feature = "stems"))]
    {
        let _ = app;
        // Still detect a previously downloaded model so UI can show status.
        if let Ok(dir) = app.path().app_data_dir() {
            let path = dir
                .join("models")
                .join("bs_roformer")
                .join("bs_roformer_ep317_sdr12.9755_quantized_uint8.onnx");
            // The same rule as the build with the stem engine uses.
            if let Ok(meta) = fs::metadata(path) {
                return meta.is_file() && meta.len() == STEMS_MODEL_BYTES;
            }
        }
        false
    }
}

/// State of the stem engine and its model, worked out anew on every call:
/// it looks at the model file, the "asked" marker file and, on Windows, the
/// installer's registry value. Never fails; what cannot be read counts as
/// not there.
#[tauri::command(async)]
pub fn get_stems_status(app: AppHandle) -> StemsStatus {
    let available = cfg!(feature = "stems");
    let model_ready = model_ready_status(&app);
    let asked = has_been_asked(&app);
    let win_intent = read_windows_install_intent();
    let is_macos = cfg!(target_os = "macos");

    // Intent: Windows checkbox still pending, or not-yet-asked on Linux/macOS.
    let install_intent = if model_ready {
        false
    } else if win_intent && !asked {
        true
    } else if !cfg!(target_os = "windows") && !asked {
        // Linux + macOS: first-run may prompt.
        true
    } else {
        false
    };

    // Auto-prompt: macOS always (until asked or ready); Win/Linux only with intent.
    let can_prompt = available
        && !model_ready
        && !asked
        && (is_macos || win_intent || !cfg!(target_os = "windows"));

    StemsStatus {
        available,
        model_ready,
        install_intent,
        can_prompt,
        has_been_asked: asked,
        model_name: STEMS_MODEL_NAME.to_string(),
        model_label: STEMS_MODEL_LABEL.to_string(),
        model_page_url: STEMS_MODEL_PAGE.to_string(),
        model_size_hint: STEMS_MODEL_SIZE.to_string(),
    }
}

/// Record that the user has been asked about the model download, so the
/// prompt does not come back: writes the marker file next to the model and
/// resets the installer's registry value on Windows. Fails when the marker
/// cannot be written.
#[tauri::command(async)]
pub fn dismiss_stems_intent(app: AppHandle) -> Result<(), String> {
    mark_asked(&app)?;
    clear_windows_install_intent();
    Ok(())
}

/// Downloads ~158 MB — blocking pool, not an async worker.
#[cfg(feature = "stems")]
#[tauri::command]
pub async fn ensure_stems_model(app: AppHandle) -> Result<(), String> {
    crate::task::run_blocking(move || {
        crate::audio::roformer::download_model(&app)?;
        mark_asked(&app)?;
        clear_windows_install_intent();
        Ok(())
    })
    .await
}

/// Memory programs can still have without the system swapping, in bytes. 0
/// when the system does not tell.
#[cfg(feature = "stems")]
fn free_memory() -> u64 {
    let Ok(mut system) = sysinfo::System::new() else {
        return 0;
    };
    system.refresh_memory_specifics(sysinfo::MemoryRefreshKind::nothing().with_ram());
    system.available_memory()
}

/// Bytes of memory the audio of a split takes on its way, for each sample of
/// the recording: the mix, what goes into the model, what comes out of it and
/// the step to undo, as `f32`, in the recorder's rate and in the model's.
#[cfg(feature = "stems")]
const MEMORY_PER_SAMPLE: u64 = 8 * 4;

/// Keeps one kind of a recording's sound and takes the other away: `vocals`,
/// or anything else for the music. Without a range it is the whole session.
/// Runs for minutes on long recordings; [`cancel_split`] stops it.
///
/// How much the model is given at a time depends on the memory that is free
/// (`roformer::pick_block`), because the system may end an app that takes
/// more than there is. When it is too little for the shortest block the
/// split fails before it starts, with `STEMS_LOW_MEMORY`, the bytes free and
/// the bytes needed (`stemsMemoryShort` in `src/utils/stemsStatus.ts`),
/// unless `ignore_memory` is set.
#[cfg(feature = "stems")]
#[tauri::command]
pub async fn split_session(
    app: AppHandle,
    session_id: String,
    mode: String,
    start_sec: Option<f64>,
    end_sec: Option<f64>,
    ignore_memory: Option<bool>,
) -> Result<SessionInfo, String> {
    crate::task::run_blocking(move || {
        let keep_vocals = matches!(mode.to_lowercase().as_str(), "vocals" | "voice");
        split_session_blocking(
            &app,
            &session_id,
            keep_vocals,
            (start_sec, end_sec),
            ignore_memory.unwrap_or(false),
        )
    })
    .await
}

/// Marks a split as running until it is dropped, also when the split fails.
#[cfg(feature = "stems")]
struct Busy;

#[cfg(feature = "stems")]
impl Busy {
    fn start() -> Result<Self, String> {
        if BUSY.swap(true, Ordering::SeqCst) {
            return Err("Stem separation already running".into());
        }
        Ok(Self)
    }
}

#[cfg(feature = "stems")]
impl Drop for Busy {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::SeqCst);
    }
}

#[cfg(feature = "stems")]
fn split_session_blocking(
    app: &AppHandle,
    session_id: &str,
    keep_vocals: bool,
    (start_sec, end_sec): (Option<f64>, Option<f64>),
    ignore_memory: bool,
) -> Result<SessionInfo, String> {
    use crate::audio::roformer;

    let _busy = Busy::start()?;
    if !roformer::model_ready(app) {
        roformer::download_model(app)?;
    }
    let (samples, sr, ch) = super::dsp::clone_session_range(session_id, start_sec, end_sec)?;

    let free = free_memory();
    let audio = samples.len() as u64 * MEMORY_PER_SAMPLE;
    let block = match roformer::pick_block(free, audio) {
        Ok(block) => block,
        Err(_) if ignore_memory => roformer::BLOCKS[roformer::BLOCKS.len() - 1],
        Err(needed) => return Err(format!("STEMS_LOW_MEMORY:{free}:{needed}")),
    };
    let vocals = roformer::separate_vocals(app, &samples, sr, ch, block)?;

    let out = if keep_vocals {
        vocals
    } else {
        // The music is the mix without the vocals.
        let mut music = samples;
        for (sample, vocal) in music.iter_mut().zip(&vocals) {
            *sample = (*sample - vocal).clamp(-1.0, 1.0);
        }
        music
    };

    mark_asked(app)?;
    super::dsp::replace_session_range(session_id, start_sec, end_sec, &out)
}

/// Stops the [`split_session`] that is running, in the middle of a step. It
/// then fails with `cancelled` and the session stays as it was. Does nothing
/// when none is running.
#[cfg(feature = "stems")]
#[tauri::command(async)]
pub fn cancel_split() {
    crate::audio::roformer::cancel_separation();
}

/// Whether a stem split is running. Only one runs at a time: a second
/// [`split_session`] fails with `Stem separation already running`. A model
/// download started by [`ensure_stems_model`] does not count.
#[cfg(feature = "stems")]
#[tauri::command(async)]
pub fn stems_busy() -> bool {
    BUSY.load(Ordering::SeqCst)
}

/// Stop a model download that is running, whether [`ensure_stems_model`] or
/// a split started it. The command that waits for the download then fails
/// with `cancelled`. [`cancel_split`] stops the separation itself.
#[cfg(feature = "stems")]
#[tauri::command(async)]
pub fn cancel_stems_model_download() {
    crate::audio::roformer::cancel_download();
}

/// Stand-in for builds without the stem engine. Always fails, with a message
/// that starts with `STEMS_ENGINE_UNAVAILABLE`; the frontend looks for that
/// word (`isStemsEngineMissing` in `src/utils/stemsStatus.ts`).
#[cfg(not(feature = "stems"))]
#[tauri::command(async)]
pub fn ensure_stems_model(_app: AppHandle) -> Result<(), String> {
    Err(
        "STEMS_ENGINE_UNAVAILABLE: Stem separation engine is not compiled into this build. \
Rebuild with --features stems."
            .into(),
    )
}

/// Stand-in for builds without the stem engine. Always fails, with a message
/// that starts with `STEMS_ENGINE_UNAVAILABLE`, and leaves the session as it
/// is.
#[cfg(not(feature = "stems"))]
#[tauri::command(async)]
pub fn split_session(
    _app: AppHandle,
    _session_id: String,
    _mode: String,
    _start_sec: Option<f64>,
    _end_sec: Option<f64>,
    _ignore_memory: Option<bool>,
) -> Result<SessionInfo, String> {
    Err(
        "STEMS_ENGINE_UNAVAILABLE: Stem separation engine is not compiled into this build. \
Rebuild with --features stems."
            .into(),
    )
}

/// Stand-in for builds without the stem engine: no split can run, so this
/// is always `false`.
#[cfg(not(feature = "stems"))]
#[tauri::command(async)]
pub fn stems_busy() -> bool {
    false
}

/// Stand-in for builds without the stem engine: there is no download to
/// stop, so this does nothing.
#[cfg(not(feature = "stems"))]
#[tauri::command(async)]
pub fn cancel_stems_model_download() {}

/// Stand-in for builds without the stem engine: no split can run, so this
/// does nothing.
#[cfg(not(feature = "stems"))]
#[tauri::command(async)]
pub fn cancel_split() {}

#[cfg(all(test, feature = "stems"))]
mod tests {
    use super::{free_memory, Busy};

    #[test]
    fn this_system_tells_what_is_free() {
        assert!(free_memory() > 1_000_000);
    }

    #[test]
    fn only_one_split_runs_at_a_time() {
        let first = Busy::start().unwrap();
        assert!(Busy::start().is_err());
        drop(first);
        assert!(Busy::start().is_ok());
    }
}
