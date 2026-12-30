//! From the microphone to the text: records until the speaker pauses, then
//! hands what was said to the chosen model.

use super::models::{language_of, Kind};
use super::moonshine::Moonshine;
use super::{models_dir, whisper, CANCEL, STOP};
use crate::audio::record;
use crate::audio::resample::resample_mono;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// The rate the models work at.
pub(super) const RATE: u32 = 16_000;

/// A model in memory.
enum Model {
    Whisper(whisper_rs::WhisperContext),
    Moonshine(Box<Moonshine>),
}

impl Model {
    /// `files` are the contents of the files of `kind`, in their order.
    fn load(kind: Kind, files: &[Vec<u8>], language: &str) -> Result<Self, String> {
        if kind == Kind::Whisper {
            let file = files.first().ok_or("The speech model is incomplete")?;
            return whisper::load(file).map(Self::Whisper);
        }
        // More threads than this do not make it any faster.
        let threads = std::thread::available_parallelism().map_or(2, |n| n.get().clamp(1, 4));
        Moonshine::load(files, language, threads).map(|model| Self::Moonshine(Box::new(model)))
    }

    /// The text of `pcm` (mono, at [`RATE`]), ready to be searched for.
    fn transcribe(
        &mut self,
        mut pcm: Vec<f32>,
        language: &str,
        hints: &[String],
    ) -> Result<String, String> {
        // Quiet microphones: the models hear full scale best.
        let peak = pcm.iter().fold(0.0f32, |max, s| max.max(s.abs()));
        if peak > 0.0 {
            let gain = (0.9 / peak).min(20.0);
            pcm.iter_mut().for_each(|s| *s *= gain);
        }
        let text = match self {
            Self::Whisper(model) => whisper::transcribe(model, pcm, language, hints)?,
            Self::Moonshine(model) => model.transcribe(&pcm, hints)?,
        };
        Ok(clean(&text))
    }
}

pub(super) fn listen(
    app: AppHandle,
    device_name: String,
    host_name: Option<String>,
    kind: Kind,
    locale: &str,
    hints: &[String],
) -> Result<String, String> {
    let dir = models_dir(&app)?;
    if !kind.is_ready(&dir, locale) {
        return Err("SPEECH_MODEL_MISSING".into());
    }
    if kind != Kind::Whisper {
        crate::onnx::ready(&app)?;
    }
    let language = language_of(locale).to_string();
    // The model is read while the user speaks, and freed again after: nobody
    // searches by voice often enough to keep it in memory.
    let files = kind.installed(&dir, locale);
    let model = std::thread::spawn({
        let language = language.clone();
        move || {
            let files = files
                .iter()
                .map(|(file, path)| file.read_verified(path))
                .collect::<Result<Vec<_>, _>>()?;
            Model::load(kind, &files, &language)
        }
    });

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
    let mut model = model
        .join()
        .map_err(|_| "The model could not be loaded")??;
    let text = model.transcribe(pcm, &language, hints)?;
    Ok(if CANCEL.load(Ordering::SeqCst) {
        String::new()
    } else {
        text
    })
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
struct Pause {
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

    fn heard(&self) -> bool {
        self.first_loud.is_some()
    }

    /// Takes the level at one moment and says whether to stop.
    fn look(&mut self, level: f32, now: Duration) -> bool {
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

/// The text as a search: without what the model writes for sounds
/// ("[Music]", "(applause)") and without the full stop of a sentence.
fn clean(text: &str) -> String {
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
        .trim_matches(|c: char| " .,!?¿¡;:…\"„“”«»。、！？-".contains(c))
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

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

    /// Needs a model and recordings, so it does not run on its own. One line
    /// per recording in `SPEECH_LIST`: locale, what is said, file (WAV, 16 bit,
    /// mono, 16 kHz), with tabs between. All that is said in a locale are the
    /// hints of that locale.
    ///
    /// `ORT_DYLIB_PATH=… SPEECH_MODELS=<app data>/models SPEECH_MODEL=moonshine-small
    /// SPEECH_LIST=… cargo test --release --features speech recordings_become_text
    /// -- --ignored --nocapture`
    #[test]
    #[ignore = "needs a downloaded model and recordings"]
    fn recordings_become_text() {
        let var = |name: &str| std::env::var(name).unwrap_or_default();
        let kind = Kind::from_id(&var("SPEECH_MODEL")).expect("SPEECH_MODEL");
        if kind != Kind::Whisper {
            crate::onnx::load(var("ORT_DYLIB_PATH").as_ref()).unwrap();
        }
        let list = std::fs::read_to_string(var("SPEECH_LIST")).unwrap();
        let rows: Vec<Vec<&str>> = list.lines().map(|l| l.split('\t').collect()).collect();
        let mut locales: Vec<&str> = rows.iter().map(|row| row[0]).collect();
        locales.dedup();
        for locale in locales {
            let files = kind.installed(var("SPEECH_MODELS").as_ref(), locale);
            if files.is_empty() {
                continue;
            }
            let start = Instant::now();
            let files: Vec<_> = files
                .iter()
                .map(|(f, path)| f.read_verified(path).unwrap())
                .collect();
            let mut model = Model::load(kind, &files, language_of(locale)).unwrap();
            let loaded = start.elapsed();
            let rows: Vec<_> = rows.iter().filter(|row| row[0] == locale).collect();
            let hints: Vec<String> = rows.iter().map(|row| row[1].to_string()).collect();
            let mut times = Vec::new();
            for row in &rows {
                let pcm: Vec<f32> = hound::WavReader::open(row[2])
                    .unwrap()
                    .samples::<i16>()
                    .map(|s| f32::from(s.unwrap()) / 32_768.0)
                    .collect();
                let start = Instant::now();
                let text = model.transcribe(pcm, language_of(locale), &hints).unwrap();
                times.push(start.elapsed());
                println!("ROW\t{}\t{locale}\tmit\t{}\t{text}", kind.id(), row[1]);
            }
            times.sort();
            println!(
                "{} {locale}: load {loaded:?}, median {:?}, longest {:?}",
                kind.id(),
                times[times.len() / 2],
                times[times.len() - 1]
            );
        }
    }
}
