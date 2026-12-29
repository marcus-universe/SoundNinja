//! Speech input for the search field: a few seconds from the microphone go
//! through whisper.cpp on this machine and come back as text. Nothing is
//! sent anywhere.
//!
//! The engine needs the `speech` feature. The model is not part of the app;
//! the user downloads it in the settings into `{app_data}/models/whisper/`.
//! Without the feature the commands are there all the same and
//! [`get_speech_status`] answers `available: false`.

use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager};

use crate::modelfile::ModelFile;
use crate::task::run_blocking;

/// Whisper `base`, all languages, quantized: small enough to download on the
/// side, good enough for the few words of a search.
const MODEL: ModelFile = ModelFile {
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base-q5_1.bin",
    bytes: 59_707_625,
    sha256: "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898",
};
const MODEL_FILENAME: &str = "ggml-base-q5_1.bin";
/// For people to read, like the two below. The exact size is in [`MODEL`].
const MODEL_LABEL: &str = "Whisper base (q5_1)";
const MODEL_SIZE: &str = "~60 MB";
const MODEL_PAGE: &str = "https://huggingface.co/ggerganov/whisper.cpp";

static CANCEL_DOWNLOAD: AtomicBool = AtomicBool::new(false);
/// One [`speech_listen`] at a time.
static BUSY: AtomicBool = AtomicBool::new(false);
/// The user has finished speaking: use what there is.
static STOP: AtomicBool = AtomicBool::new(false);
/// The user has changed their mind: throw it away.
static CANCEL: AtomicBool = AtomicBool::new(false);

/// What the frontend needs to decide whether to show the microphone button,
/// and what pressing it does.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechStatus {
    /// This build has the engine and this CPU can run it.
    pub available: bool,
    pub model_ready: bool,
    pub model_label: String,
    pub model_size_hint: String,
    pub model_page_url: String,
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

fn available() -> bool {
    cfg!(feature = "speech") && cpu_can()
}

fn model_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("models").join("whisper").join(MODEL_FILENAME))
}

/// State of the engine and its model, looked up anew on every call.
#[tauri::command(async)]
pub fn get_speech_status(app: AppHandle) -> SpeechStatus {
    SpeechStatus {
        available: available(),
        model_ready: model_path(&app).is_ok_and(|path| MODEL.is_ready(&path)),
        model_label: MODEL_LABEL.into(),
        model_size_hint: MODEL_SIZE.into(),
        model_page_url: MODEL_PAGE.into(),
    }
}

/// Downloads the model unless it is there. Progress goes out as the event
/// `speech_model_progress` (percent). Fails with `cancelled` after
/// [`cancel_speech_model_download`].
#[tauri::command]
pub async fn ensure_speech_model(app: AppHandle) -> Result<(), String> {
    if !available() {
        return Err("SPEECH_UNAVAILABLE: this build has no speech engine.".into());
    }
    run_blocking(move || {
        let path = model_path(&app)?;
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        CANCEL_DOWNLOAD.store(false, Ordering::SeqCst);
        MODEL.download(&path, &CANCEL_DOWNLOAD, |pct| {
            let _ = app.emit("speech_model_progress", pct);
        })
    })
    .await
}

/// Stops a running model download. Without one this does nothing.
#[tauri::command]
pub fn cancel_speech_model_download() {
    CANCEL_DOWNLOAD.store(true, Ordering::SeqCst);
}

/// Deletes the downloaded model.
#[tauri::command(async)]
pub fn remove_speech_model(app: AppHandle) -> Result<(), String> {
    let path = model_path(&app)?;
    if path.exists() {
        std::fs::remove_file(path).map_err(|e| e.to_string())?;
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
/// Empty when nothing was said or [`speech_stop`] cancelled it. `language` is
/// a locale of the app (`de`, `zh-Hans`). `hints` are words that are likely to
/// be said, the most likely first: names of sounds are rarely words the model
/// would guess on its own.
///
/// Events: `record_level` as in any recording, and `speech_thinking` when the
/// recording is over and the text is being worked out.
#[tauri::command]
pub async fn speech_listen(
    app: AppHandle,
    device_name: String,
    host_name: Option<String>,
    language: String,
    hints: Vec<String>,
) -> Result<String, String> {
    if !available() {
        return Err("SPEECH_UNAVAILABLE: this build has no speech engine.".into());
    }
    run_blocking(move || {
        if BUSY.swap(true, Ordering::SeqCst) {
            return Err("Already listening".into());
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
        listen(app, device_name, host_name, &language, &hints)
    })
    .await
}

#[cfg(not(feature = "speech"))]
fn listen(
    _app: AppHandle,
    _device_name: String,
    _host_name: Option<String>,
    _language: &str,
    _hints: &[String],
) -> Result<String, String> {
    Err("SPEECH_UNAVAILABLE: this build has no speech engine.".into())
}

#[cfg(feature = "speech")]
use engine::listen;

#[cfg(feature = "speech")]
mod engine {
    use super::{model_path, CANCEL, MODEL, STOP};
    use crate::audio::record;
    use crate::audio::resample::resample_mono;
    use std::sync::atomic::Ordering;
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Emitter};
    use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

    /// The rate the model works at.
    const RATE: u32 = 16_000;
    /// The model gives nothing for less than a second of audio.
    const LEAST_SAMPLES: usize = RATE as usize * 5 / 4;
    /// Characters of hints. The model looks at the last 224 tokens of what it
    /// is given; more would push out the ones that matter.
    const HINT_CHARS: usize = 400;

    pub(super) fn listen(
        app: AppHandle,
        device_name: String,
        host_name: Option<String>,
        language: &str,
        hints: &[String],
    ) -> Result<String, String> {
        let path = model_path(&app)?;
        if !MODEL.is_ready(&path) {
            return Err("SPEECH_MODEL_MISSING".into());
        }
        // The model is read while the user speaks, and freed again after:
        // nobody searches by voice often enough to keep it in memory.
        let model = std::thread::spawn(move || load(&MODEL.read_verified(&path)?));

        record::start_recording_blocking(app.clone(), device_name, host_name, false)?;
        let heard = wait_for_pause();
        let take = record::finish_take(&app);
        if !heard || CANCEL.load(Ordering::SeqCst) {
            return Ok(String::new());
        }
        let take = take?;
        let _ = app.emit("speech_thinking", ());
        let mono = to_mono(&take.samples, take.channels as usize);
        let pcm = resample_mono(&mono, take.sample_rate, RATE)?;
        let model = model
            .join()
            .map_err(|_| "The model could not be loaded")??;
        let text = transcribe(&model, pcm, language, hints)?;
        Ok(if CANCEL.load(Ordering::SeqCst) {
            String::new()
        } else {
            text
        })
    }

    pub(super) fn load(bytes: &[u8]) -> Result<WhisperContext, String> {
        // Sends the engine's messages nowhere instead of to stderr.
        whisper_rs::install_logging_hooks();
        WhisperContext::new_from_buffer_with_params(bytes, WhisperContextParameters::default())
            .map_err(|e| format!("The speech model could not be loaded: {e}"))
    }

    /// Returns once the speaker is done; false when nobody spoke.
    fn wait_for_pause() -> bool {
        let start = Instant::now();
        let mut pause = Pause::default();
        loop {
            std::thread::sleep(Duration::from_millis(20));
            if STOP.load(Ordering::SeqCst) {
                // Pressed by hand: there may be speech too quiet to notice.
                return true;
            }
            if pause.look(record::get_record_level(), start.elapsed()) {
                return pause.heard();
            }
        }
    }

    /// Finds the end of what is said by the level of the microphone.
    pub(super) struct Pause {
        /// The quietest level so far, the noise of the room.
        floor: f32,
        first_loud: Option<Duration>,
        last_loud: Duration,
    }

    impl Default for Pause {
        fn default() -> Self {
            Self {
                floor: 1.0,
                first_loud: None,
                last_loud: Duration::ZERO,
            }
        }
    }

    impl Pause {
        /// Opening a device often clicks; what comes this early is no speech.
        const SETTLE: Duration = Duration::from_millis(250);
        /// So long nothing may be said before it is given up.
        const NO_SPEECH: Duration = Duration::from_secs(6);
        /// So long a gap between two words may be.
        const GAP: Duration = Duration::from_millis(1100);
        const LONGEST: Duration = Duration::from_secs(15);

        pub(super) fn heard(&self) -> bool {
            self.first_loud.is_some()
        }

        /// Takes the level at one moment and says whether to stop.
        pub(super) fn look(&mut self, level: f32, now: Duration) -> bool {
            if now < Self::SETTLE {
                return false;
            }
            // Zero is a device that has not delivered yet, not a quiet room.
            if level > 0.0 {
                self.floor = self.floor.min(level);
            }
            if level > (self.floor * 3.0).max(0.015) {
                self.first_loud.get_or_insert(now);
                self.last_loud = now;
            }
            if now >= Self::LONGEST {
                return true;
            }
            match self.first_loud {
                None => now >= Self::NO_SPEECH,
                Some(_) => now - self.last_loud >= Self::GAP,
            }
        }
    }

    fn to_mono(samples: &[f32], channels: usize) -> Vec<f32> {
        let channels = channels.max(1);
        samples
            .chunks_exact(channels)
            .map(|frame| frame.iter().sum::<f32>() / channels as f32)
            .collect()
    }

    pub(super) fn transcribe(
        model: &WhisperContext,
        mut pcm: Vec<f32>,
        language: &str,
        hints: &[String],
    ) -> Result<String, String> {
        // Quiet microphones: the model hears full scale best.
        let peak = pcm.iter().fold(0.0f32, |max, s| max.max(s.abs()));
        if peak > 0.0 {
            let gain = (0.9 / peak).min(20.0);
            pcm.iter_mut().for_each(|s| *s *= gain);
        }
        if pcm.len() < LEAST_SAMPLES {
            pcm.resize(LEAST_SAMPLES, 0.0);
        }

        let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
        let language = language.split('-').next().unwrap_or("en");
        // A name the engine does not know makes it fail instead of guess.
        let known = whisper_rs::get_lang_id(language).is_some();
        params.set_language(Some(if known { language } else { "auto" }));
        params.set_n_threads(
            std::thread::available_parallelism().map_or(2, |n| n.get().clamp(1, 6)) as _,
        );
        params.set_translate(false);
        params.set_no_context(true);
        params.set_no_timestamps(true);
        params.set_single_segment(true);
        params.set_suppress_nst(true);
        params.set_print_special(false);
        params.set_print_progress(false);
        params.set_print_realtime(false);
        params.set_print_timestamps(false);
        params.set_initial_prompt(&prompt(hints));

        let mut state = model.create_state().map_err(|e| e.to_string())?;
        state.full(params, &pcm).map_err(|e| e.to_string())?;
        let text: String = state
            .as_iter()
            .filter_map(|segment| segment.to_str_lossy().ok().map(|text| text.into_owned()))
            .collect();
        Ok(clean(&text))
    }

    /// The hints as the text that came before, which is how the model takes
    /// them.
    pub(super) fn prompt(hints: &[String]) -> String {
        let mut out = String::new();
        for hint in hints {
            let hint = hint.replace('\0', " ");
            let hint = hint.trim();
            if hint.is_empty() {
                continue;
            }
            if out.chars().count() + hint.chars().count() > HINT_CHARS {
                break;
            }
            if !out.is_empty() {
                out.push_str(", ");
            }
            out.push_str(hint);
        }
        out
    }

    /// The text as a search: without what the model writes for sounds
    /// ("[Music]", "(applause)") and without the full stop of a sentence.
    pub(super) fn clean(text: &str) -> String {
        let mut out = String::new();
        let mut depth = 0u32;
        for c in text.chars() {
            match c {
                '[' | '(' | '（' | '【' => depth += 1,
                ']' | ')' | '）' | '】' => depth = depth.saturating_sub(1),
                '♪' | '♫' | '*' => {}
                _ if depth == 0 => out.push(c),
                _ => {}
            }
        }
        let words: Vec<&str> = out.split_whitespace().collect();
        words
            .join(" ")
            .trim_matches(|c: char| " .,!?;:…\"„“”«»。、！？-".contains(c))
            .to_string()
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_model_is_pinned_to_one_revision_and_one_checksum() {
        crate::modelfile::assert_pinned(&super::MODEL);
    }
}

#[cfg(all(test, feature = "speech"))]
mod engine_tests {
    use super::engine::{clean, load, prompt, transcribe, Pause};
    use std::time::Duration;

    /// Feeds one level every 20 ms and returns the second it stops at.
    fn stops_at(level: impl Fn(f32) -> f32) -> (f32, bool) {
        let mut pause = Pause::default();
        for step in 0.. {
            let at = step as f32 * 0.02;
            if pause.look(level(at), Duration::from_secs_f32(at)) {
                return (at, pause.heard());
            }
        }
        unreachable!()
    }

    #[test]
    fn listening_ends_when_the_speaker_pauses() {
        // Words from 1 s to 2.5 s with a short gap between them.
        let (at, heard) = stops_at(|t| match t {
            t if (1.0..1.6).contains(&t) || (2.0..2.5).contains(&t) => 0.3,
            _ => 0.004,
        });
        assert!(heard);
        assert!((3.5..3.8).contains(&at), "{at}");
    }

    #[test]
    fn a_noisy_room_is_not_taken_for_speech() {
        let (at, heard) = stops_at(|t| if t < 0.2 { 0.9 } else { 0.05 });
        assert!(!heard, "the click of the device or the noise counted");
        assert!((5.9..6.2).contains(&at), "{at}");

        let (at, heard) = stops_at(|t| if (1.0..2.0).contains(&t) { 0.4 } else { 0.05 });
        assert!(heard);
        assert!((3.0..3.3).contains(&at), "{at}");
    }

    #[test]
    fn listening_ends_even_when_the_speaker_does_not() {
        let (at, heard) = stops_at(|t| if t < 0.5 { 0.004 } else { 0.3 });
        assert!(heard);
        assert!((14.9..15.1).contains(&at), "{at}");
        // A device that delivers nothing.
        assert!(!stops_at(|_| 0.0).1);
    }

    #[test]
    fn the_text_is_cleaned_for_a_search() {
        assert_eq!(clean(" Air horn."), "Air horn");
        assert_eq!(clean("[BLANK_AUDIO]"), "");
        assert_eq!(clean(" (upbeat music) Drum  roll!"), "Drum roll");
        assert_eq!(clean("拍手。"), "拍手");
        assert_eq!(clean("♪ ♪"), "");
        assert_eq!(clean("rock'n'roll 2"), "rock'n'roll 2");
    }

    #[test]
    fn hints_are_joined_up_to_a_limit() {
        let hints: Vec<String> = ["Air Horn", " ", "Drum\0Roll"].map(String::from).into();
        assert_eq!(prompt(&hints), "Air Horn, Drum Roll");
        assert_eq!(prompt(&[]), "");
        let many = vec!["Vine Boom".to_string(); 500];
        assert!(prompt(&many).len() <= 2 * 400);
        assert!(prompt(&many).ends_with("Vine Boom"));
    }

    /// Needs the model and a recording, so it does not run on its own:
    /// `SPEECH_MODEL=… SPEECH_WAV=… SPEECH_LANG=de cargo test --features speech
    /// a_recording_becomes_text -- --ignored --nocapture`
    #[test]
    #[ignore = "needs a downloaded model and a recording"]
    fn a_recording_becomes_text() {
        let var = |name: &str| std::env::var(name).unwrap_or_default();
        let model = super::MODEL
            .read_verified(std::path::Path::new(&var("SPEECH_MODEL")))
            .unwrap();
        let start = std::time::Instant::now();
        let model = load(&model).unwrap();
        let loaded = start.elapsed();
        for wav in var("SPEECH_WAV").split(',') {
            let mut reader = hound::WavReader::open(wav).unwrap();
            let rate = reader.spec().sample_rate;
            let pcm: Vec<f32> = reader
                .samples::<i16>()
                .map(|s| s.unwrap() as f32 / 32_768.0)
                .collect();
            let pcm = crate::audio::resample::resample_mono(&pcm, rate, 16_000).unwrap();
            let hints: Vec<String> = var("SPEECH_HINTS").split(',').map(String::from).collect();
            for hints in [&[][..], &hints[..]] {
                let start = std::time::Instant::now();
                let text = transcribe(&model, pcm.clone(), &var("SPEECH_LANG"), hints).unwrap();
                println!("{wav}: {text:?} in {:?} (load {loaded:?})", start.elapsed());
            }
        }
    }
}
