//! Stem separation: takes voice and music apart in the Record Editor.
//!
//! - `models`: which models there are, their download
//! - `engine`: runs one over the audio, on the processor or the graphics card
//! - `roformer`, `demucs`: what goes into each network and comes out
//! - `layout`, `stft`, `graph`, `notes`: blocks, spectrum, changes to the
//!   model files, what was learned about this computer
//!
//! All but `models` and the commands here need the `stems` feature. Without it
//! the commands that compute answer with `STEMS_ENGINE_UNAVAILABLE`.

#[cfg(feature = "stems")]
mod demucs;
#[cfg(feature = "stems")]
mod engine;
#[cfg(feature = "stems")]
mod graph;
#[cfg(feature = "stems")]
mod layout;
pub mod models;
#[cfg(feature = "stems")]
mod notes;
#[cfg(feature = "stems")]
mod roformer;
#[cfg(feature = "stems")]
mod stft;

use models::{models_dir, Model};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::AppHandle;

use super::dsp::SessionInfo;

/// Samples per second both models work with. Audio at another rate is
/// resampled before the model runs and back afterwards.
#[cfg(feature = "stems")]
const RATE: usize = 44_100;

#[cfg(feature = "stems")]
use std::sync::atomic::{AtomicBool, Ordering};

#[cfg(feature = "stems")]
static BUSY: AtomicBool = AtomicBool::new(false);

/// One model, as the settings and the Record Editor show it.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    pub id: &'static str,
    pub label: &'static str,
    pub page_url: &'static str,
    /// Size of the download.
    pub bytes: u64,
    /// The file is there and has the right size.
    pub ready: bool,
}

/// What the frontend needs to decide whether stem separation can run, and
/// whether to offer a download. Returned by [`get_stems_status`].
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StemsStatus {
    /// True when this binary was compiled with `--features stems`.
    pub available: bool,
    /// The one to suggest comes first.
    pub models: Vec<ModelStatus>,
    /// True when the UI may offer a download without being asked.
    pub can_prompt: bool,
}

fn asked_marker_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = models_dir(app)?;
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

/// State of the stem engine and its models, worked out anew on every call: it
/// looks at the model files, the "asked" marker file and, on Windows, the
/// installer's registry value. Never fails; what cannot be read counts as not
/// there.
#[tauri::command(async)]
pub fn get_stems_status(app: AppHandle) -> StemsStatus {
    let available = cfg!(feature = "stems");
    let dir = models_dir(&app).unwrap_or_default();
    let models = Model::ALL.map(|model| ModelStatus {
        id: model.id(),
        label: model.label(),
        page_url: model.page(),
        bytes: model.file().bytes,
        ready: model.is_ready(&dir),
    });
    // The Windows installer has asked already; only what it was told to fetch
    // and has not is worth a question.
    let wanted = !cfg!(target_os = "windows") || read_windows_install_intent();
    let can_prompt =
        available && wanted && !models.iter().any(|m| m.ready) && !has_been_asked(&app);
    StemsStatus {
        available,
        models: models.into(),
        can_prompt,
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

fn model_of(id: &str) -> Result<Model, String> {
    Model::from_id(id).ok_or_else(|| format!("There is no model {id}"))
}

/// Downloads a model unless it is there. Reports percent as
/// `stems_model_progress` and as a step of `stems_progress`. On the blocking
/// pool: this takes minutes.
#[cfg(feature = "stems")]
#[tauri::command]
pub async fn ensure_stems_model(app: AppHandle, model: String) -> Result<(), String> {
    use tauri::Emitter;
    let model = model_of(&model)?;
    crate::task::run_blocking(move || {
        models::download(model, &models_dir(&app)?, |percent| {
            engine::Progress::stage("download", percent.into(), "Downloading the model…")
                .emit(&app);
            let _ = app.emit("stems_model_progress", percent);
        })?;
        mark_asked(&app)?;
        clear_windows_install_intent();
        Ok(())
    })
    .await
}

/// Deletes the file of a model. Refused while a separation runs.
#[tauri::command(async)]
pub fn remove_stems_model(app: AppHandle, model: String) -> Result<(), String> {
    #[cfg(feature = "stems")]
    let _busy = Busy::start()?;
    models::remove(model_of(&model)?, &models_dir(&app)?)
}

/// What this computer has to compute with, and what is known about it.
#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StemsHardware {
    /// Cores of the processor.
    pub cores: usize,
    /// Threads that are used without a setting.
    pub usual_threads: usize,
    /// The system names a graphics card, and this build has the add-on for it.
    pub has_card: bool,
    pub models: Vec<ModelNotes>,
}

/// What was found out while separating with a model.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelNotes {
    pub id: &'static str,
    /// `right`, `wrong`, `failed`, `slow` or `crashed`; none before the card
    /// was tried.
    #[cfg(feature = "stems")]
    pub card: Option<notes::Verdict>,
    /// Seconds for each second of audio.
    pub processor_pace: Option<f64>,
    pub card_pace: Option<f64>,
}

/// Asks the system for a graphics card, which loads the engine. So this is for
/// the settings only.
#[cfg(feature = "stems")]
#[tauri::command(async)]
pub fn get_stems_hardware(app: AppHandle) -> Result<StemsHardware, String> {
    let runtime = crate::onnx::ready(&app)?;
    let dir = models_dir(&app)?;
    let models = Model::ALL.map(|model| {
        let path = model.path(&dir);
        let notes = notes::Notes::load(&path, engine::usual_threads(), &runtime.gpu_name());
        ModelNotes {
            id: model.id(),
            card: notes.verdict(),
            processor_pace: notes.processor.map(|pace| pace.per_second),
            card_pace: notes.card.map(|pace| pace.per_second),
        }
    });
    Ok(StemsHardware {
        cores: engine::cores(),
        usual_threads: engine::usual_threads(),
        has_card: runtime.has_gpu(),
        models: models.into(),
    })
}

/// Forgets what came out when the graphics card was tried, so that the next
/// separation tries it again: after a new driver, for example.
#[cfg(feature = "stems")]
#[tauri::command(async)]
pub fn forget_stems_card(app: AppHandle) -> Result<(), String> {
    let _busy = Busy::start()?;
    let card = crate::onnx::ready(&app)?.gpu_name();
    let dir = models_dir(&app)?;
    for path in Model::ALL.map(|model| model.path(&dir)) {
        let mut notes = notes::Notes::load(&path, engine::usual_threads(), &card);
        notes.forget_card();
        notes.save(&path);
    }
    Ok(())
}

/// How to separate, as it is set.
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(not(feature = "stems"), allow(dead_code))]
pub struct SplitOptions {
    /// Id of the model.
    model: String,
    /// `auto`, `gpu` or `cpu`.
    #[cfg(feature = "stems")]
    #[serde(default)]
    device: engine::Device,
    /// Threads on the processor; 0 leaves it to the app.
    #[serde(default)]
    threads: usize,
    /// Also when too little memory is free.
    #[serde(default)]
    ignore_memory: bool,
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
/// (`engine::longest_block`), because the system may end an app that takes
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
    options: SplitOptions,
) -> Result<SessionInfo, String> {
    crate::task::run_blocking(move || {
        let keep_vocals = matches!(mode.to_lowercase().as_str(), "vocals" | "voice");
        split_session_blocking(
            &app,
            &session_id,
            keep_vocals,
            (start_sec, end_sec),
            &options,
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
    options: &SplitOptions,
) -> Result<SessionInfo, String> {
    let _busy = Busy::start()?;
    let model = model_of(&options.model)?;
    if !model.is_ready(&models_dir(app)?) {
        return Err("STEMS_MODEL_MISSING".into());
    }
    let (samples, sr, ch) = super::dsp::clone_session_range(session_id, start_sec, end_sec)?;

    let free = free_memory();
    let audio = samples.len() as u64 * MEMORY_PER_SAMPLE;
    let most_frames = match engine::longest_block(model, free, audio) {
        Ok(frames) => frames,
        Err(_) if options.ignore_memory => roformer::FEWEST_FRAMES,
        Err(needed) => return Err(format!("STEMS_LOW_MEMORY:{free}:{needed}")),
    };
    let audio = engine::Audio {
        samples: &samples,
        sample_rate: sr,
        channels: ch,
    };
    let options = engine::Options {
        model,
        device: options.device,
        threads: match options.threads {
            0 => engine::usual_threads(),
            set => set.min(engine::cores()),
        },
        most_frames,
    };
    let vocals = engine::separate_vocals(app, &audio, &options)?;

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
    engine::cancel_separation();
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
    models::cancel_download();
}

/// What the stand-ins for builds without the stem engine fail with. The
/// frontend looks for the first word (`isStemsEngineMissing` in
/// `src/utils/stemsStatus.ts`).
#[cfg(not(feature = "stems"))]
fn unavailable<T>() -> Result<T, String> {
    Err(
        "STEMS_ENGINE_UNAVAILABLE: Stem separation engine is not compiled into this build. \
Rebuild with --features stems."
            .into(),
    )
}

/// Stand-in for builds without the stem engine. Always fails.
#[cfg(not(feature = "stems"))]
#[tauri::command(async)]
pub fn ensure_stems_model(_app: AppHandle, _model: String) -> Result<(), String> {
    unavailable()
}

/// Stand-in for builds without the stem engine. Always fails.
#[cfg(not(feature = "stems"))]
#[tauri::command(async)]
pub fn get_stems_hardware(_app: AppHandle) -> Result<StemsHardware, String> {
    unavailable()
}

/// Stand-in for builds without the stem engine. Always fails.
#[cfg(not(feature = "stems"))]
#[tauri::command(async)]
pub fn forget_stems_card(_app: AppHandle) -> Result<(), String> {
    unavailable()
}

/// Stand-in for builds without the stem engine. Always fails, and leaves the
/// session as it is.
#[cfg(not(feature = "stems"))]
#[tauri::command(async)]
pub fn split_session(
    _app: AppHandle,
    _session_id: String,
    _mode: String,
    _start_sec: Option<f64>,
    _end_sec: Option<f64>,
    _options: SplitOptions,
) -> Result<SessionInfo, String> {
    unavailable()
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
