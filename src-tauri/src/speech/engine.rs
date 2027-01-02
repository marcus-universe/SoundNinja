//! From the microphone to the text: records until the speaker pauses, then
//! hands what was said to the chosen model. In truth it hands it over earlier and
//! often has the text when the pause is long enough, see [`hear_out`].

use super::models::{language_of, Kind};
use super::moonshine::Moonshine;
use super::whisper::Whisper;
use super::{models_dir, CANCEL, STOP};
use crate::audio::record::{self, Take};
use crate::audio::resample::resample_mono;
use crate::onnx::Runtime;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// The rate the models work at.
pub(super) const RATE: u32 = 16_000;

/// A model in memory.
enum Model {
    Whisper(Box<Whisper>),
    Moonshine(Box<Moonshine>),
}

impl Model {
    /// `files` are the contents of the files of `kind`, in their order.
    /// `runtime` is what Moonshine computes with; Whisper needs none.
    fn load(
        kind: Kind,
        files: &[Vec<u8>],
        language: &str,
        runtime: Option<&Runtime>,
    ) -> Result<Self, String> {
        let threads = threads_for(std::thread::available_parallelism().map_or(2, |n| n.get()));
        if kind == Kind::Whisper {
            let file = files.first().ok_or("The speech model is incomplete")?;
            return Whisper::load(file, threads).map(|model| Self::Whisper(Box::new(model)));
        }
        // More threads than this do not make it any faster.
        let runtime = runtime.ok_or("ONNX Runtime is not loaded")?;
        Moonshine::load(runtime, files, language, threads.min(4))
            .map(|model| Self::Moonshine(Box::new(model)))
    }

    /// The text of `pcm` (mono, at [`RATE`]), ready to be searched for. Ends
    /// early, with whatever text, once `stop` is set.
    fn transcribe(
        &mut self,
        pcm: &[f32],
        language: &str,
        hints: &[String],
        stop: &Arc<AtomicBool>,
    ) -> Result<String, String> {
        let mut pcm = spoken_part(pcm).to_vec();
        // Quiet microphones: the models hear full scale best.
        let peak = peak(&pcm);
        if peak > 0.0 {
            let gain = (0.9 / peak).min(20.0);
            pcm.iter_mut().for_each(|s| *s *= gain);
        }
        let text = match self {
            Self::Whisper(model) => model.transcribe(pcm, language, hints, stop)?,
            Self::Moonshine(model) => model.transcribe(&pcm, hints, stop)?,
        };
        Ok(clean(&text))
    }
}

/// How many of `cores` a model may use. The rest keeps the window, and what is
/// being played, going.
fn threads_for(cores: usize) -> usize {
    match cores {
        0..=2 => cores.max(1),
        3..=4 => cores - 1,
        _ => (cores * 3 / 4).min(6),
    }
}

/// The thread that has the model. It loads it while the user speaks and ends,
/// and the memory with it, when this is dropped: nobody searches by voice
/// often enough to keep it.
struct Worker {
    jobs: mpsc::Sender<Job>,
}

struct Job {
    take: Take,
    stop: Arc<AtomicBool>,
    answer: mpsc::Sender<Result<String, String>>,
}

/// A text that is being worked out. Dropping it gives it up.
struct Pending {
    stop: Arc<AtomicBool>,
    answer: mpsc::Receiver<Result<String, String>>,
    /// Came in already.
    text: Option<Result<String, String>>,
}

impl Worker {
    fn start(
        load: impl FnOnce() -> Result<Model, String> + Send + 'static,
        language: String,
        hints: Vec<String>,
    ) -> Self {
        let (jobs, todo) = mpsc::channel::<Job>();
        std::thread::spawn(move || {
            let mut model = load();
            for job in todo {
                if job.stop.load(Ordering::Relaxed) {
                    continue;
                }
                let text = match &mut model {
                    Ok(model) => to_pcm(&job.take)
                        .and_then(|pcm| model.transcribe(&pcm, &language, &hints, &job.stop)),
                    Err(e) => Err(e.clone()),
                };
                let _ = job.answer.send(text);
            }
        });
        Self { jobs }
    }

    fn ask(&self, take: Take) -> Pending {
        let stop = Arc::new(AtomicBool::new(false));
        let (answer, receiver) = mpsc::channel();
        let _ = self.jobs.send(Job {
            take,
            stop: Arc::clone(&stop),
            answer,
        });
        Pending {
            stop,
            answer: receiver,
            text: None,
        }
    }
}

impl Pending {
    /// Waits at most `wait` for the text.
    fn look(&mut self, wait: Duration) -> Option<&Result<String, String>> {
        if self.text.is_none() {
            self.text = match self.answer.recv_timeout(wait) {
                Ok(text) => Some(text),
                Err(mpsc::RecvTimeoutError::Timeout) => None,
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    Some(Err("The speech model stopped unexpectedly".into()))
                }
            };
        }
        self.text.as_ref()
    }
}

impl Drop for Pending {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}

/// How often the microphone and the buttons are looked at.
const TICK: Duration = Duration::from_millis(20);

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
    let runtime = match kind {
        Kind::Whisper => None,
        _ => Some(crate::onnx::ready(&app)?),
    };
    let language = language_of(locale).to_string();
    let files = kind.installed(&dir, locale);
    let load = {
        let language = language.clone();
        move || {
            let files = files
                .iter()
                .map(|(file, path)| file.read_verified(path))
                .collect::<Result<Vec<_>, _>>()?;
            Model::load(kind, &files, &language, runtime.as_ref())
        }
    };

    record::start_recording_blocking(app.clone(), device_name, host_name, false)?;
    let worker = Worker::start(load, language, hints.to_vec());
    let (end, ahead) = hear_out(&worker, hints);
    let take = record::finish_take(&app);
    let mut pending = match (end, ahead) {
        (End::Nothing, _) => return Ok(String::new()),
        // Nothing was said since it was begun, so it is about all there is.
        (_, Some(ahead)) => ahead,
        (End::ByHand, None) => {
            let take = take?;
            if !has_voice(
                &to_mono(&take.samples, take.channels as usize),
                take.sample_rate,
            ) {
                return Ok(String::new());
            }
            worker.ask(take)
        }
        (End::Pause, None) => worker.ask(take?),
    };
    let _ = app.emit("speech_thinking", ());
    while pending.look(TICK).is_none() {
        if CANCEL.load(Ordering::SeqCst) {
            // Whatever the model is doing, it is not waited for.
            return Ok(String::new());
        }
    }
    if CANCEL.load(Ordering::SeqCst) {
        return Ok(String::new());
    }
    pending.text.take().unwrap_or(Ok(String::new()))
}

/// How listening ended.
#[derive(Clone, Copy, PartialEq)]
enum End {
    /// Nobody spoke, or the user has changed their mind.
    Nothing,
    /// The speaker is done.
    Pause,
    /// The user has pressed the button.
    ByHand,
}

/// Returns once the speaker is done. In a first short pause the model already
/// begins with what was said until then; if that was all, its text is there,
/// or nearly, when the pause is long enough to be the end.
fn hear_out(worker: &Worker, hints: &[String]) -> (End, Option<Pending>) {
    let start = Instant::now();
    let mut pause = Pause::default();
    let mut ahead: Option<Pending> = None;
    loop {
        std::thread::sleep(TICK);
        if CANCEL.load(Ordering::SeqCst) {
            return (End::Nothing, None);
        }
        if STOP.load(Ordering::SeqCst) {
            // There may be speech too quiet to notice.
            return (End::ByHand, ahead);
        }
        let now = start.elapsed();
        let over = pause.look(record::level_once_delivered(), now);
        if over && !pause.heard() {
            return (End::Nothing, None);
        }
        let quiet = pause.quiet(now);
        if quiet < Pause::SHORT {
            // Speaking again: what was begun is not all of it.
            ahead = None;
        } else if ahead.is_none() {
            ahead = record::peek_take().map(|take| worker.ask(take));
        }
        if over {
            return (End::Pause, ahead);
        }
        // The name of a sound, word for word: no need to wait for more.
        if quiet >= Pause::SURE {
            if let Some(Ok(text)) = ahead.as_mut().and_then(|a| a.look(Duration::ZERO)) {
                if is_name(text, hints) {
                    return (End::Pause, ahead);
                }
            }
        }
    }
}

fn is_name(text: &str, names: &[String]) -> bool {
    let text = text.to_lowercase();
    !text.is_empty() && names.iter().any(|name| name.trim().to_lowercase() == text)
}

/// Finds the end of what is said by the level of the microphone.
struct Pause {
    /// The levels of the last seconds that no later one is below, with their
    /// time. The first is the noise of the room: speech has gaps, noise none.
    lows: VecDeque<(Duration, f32)>,
    /// How long it was loud altogether.
    loud: Duration,
    last_loud: Duration,
    last_look: Duration,
}

impl Default for Pause {
    fn default() -> Self {
        Self {
            lows: VecDeque::new(),
            loud: Duration::ZERO,
            last_loud: Duration::ZERO,
            last_look: Duration::ZERO,
        }
    }
}

impl Pause {
    /// Opening a device often clicks; what comes this early is no speech.
    const SETTLE: Duration = Duration::from_millis(250);
    /// How far back the noise of the room is looked for. A device may begin
    /// with silence and then deliver the room; this is how long that misleads.
    const ROOM: Duration = Duration::from_secs(3);
    /// So long nothing may be said before it is given up.
    const NO_SPEECH: Duration = Duration::from_secs(4);
    /// Shorter than any word: the click of a mouse, a knock on the table.
    const LEAST_LOUD: Duration = Duration::from_millis(80);
    /// A gap as there is between two words.
    const SHORT: Duration = Duration::from_millis(300);
    /// A gap that is enough when what was said is the name of a sound.
    const SURE: Duration = Duration::from_millis(500);
    /// So long a gap between two words may be.
    const GAP: Duration = Duration::from_millis(900);
    const LONGEST: Duration = Duration::from_secs(15);

    fn heard(&self) -> bool {
        self.loud >= Self::LEAST_LOUD
    }

    /// How long nothing was said since something was; zero before that.
    fn quiet(&self, now: Duration) -> Duration {
        if self.heard() {
            now.saturating_sub(self.last_loud)
        } else {
            Duration::ZERO
        }
    }

    /// Takes the level at one moment, None while the device has not delivered
    /// anything, and says whether to stop.
    fn look(&mut self, level: Option<f32>, now: Duration) -> bool {
        let step = now.saturating_sub(self.last_look);
        self.last_look = now;
        if now < Self::SETTLE {
            return false;
        }
        if let Some(level) = level {
            while self.lows.back().is_some_and(|low| low.1 >= level) {
                self.lows.pop_back();
            }
            self.lows.push_back((now, level));
            while now.saturating_sub(self.lows[0].0) > Self::ROOM {
                self.lows.pop_front();
            }
        }
        let level = level.unwrap_or(0.0);
        let room = self.lows.front().map_or(1.0, |low| low.1);
        if level > (room * 3.0).max(0.015) {
            // A hiccup of the computer is not a long word.
            self.loud += step.min(TICK * 2);
            self.last_loud = now;
        } else if !self.heard() && now.saturating_sub(self.last_loud) >= Self::SHORT {
            self.loud = Duration::ZERO;
        }
        if now >= Self::LONGEST {
            return true;
        }
        if self.heard() {
            self.quiet(now) >= Self::GAP
        } else {
            now >= Self::NO_SPEECH
        }
    }
}

fn to_pcm(take: &Take) -> Result<Vec<f32>, String> {
    let mono = to_mono(&take.samples, take.channels as usize);
    resample_mono(&mono, take.sample_rate, RATE)
}

fn peak(pcm: &[f32]) -> f32 {
    pcm.iter().fold(0.0f32, |max, s| max.max(s.abs()))
}

/// Without the silence before and after, which costs time and tempts a model
/// to make something up. `pcm` is at [`RATE`].
fn spoken_part(pcm: &[f32]) -> &[f32] {
    const FRAME: usize = RATE as usize / 50;
    /// Quiet sounds at either end of a word are kept: 0.3 s.
    const MARGIN: usize = FRAME * 15;
    let loud = peak(pcm) * 0.08;
    let mut frames = pcm.chunks(FRAME).map(|frame| peak(frame) > loud);
    let Some(first) = frames.position(|loud| loud) else {
        return pcm;
    };
    let last = first
        + frames
            .enumerate()
            .rfind(|(_, loud)| *loud)
            .map_or(0, |(i, _)| i + 1);
    &pcm[(first * FRAME).saturating_sub(MARGIN)..((last + 1) * FRAME + MARGIN).min(pcm.len())]
}

/// Whether anything in a take stands out from the noise of the room for as
/// long as a short word takes.
fn has_voice(mono: &[f32], rate: u32) -> bool {
    /// 30 ms each.
    const LEAST_FRAMES: usize = 4;
    let frame = (rate as usize * 3 / 100).max(1);
    // Without the start, where many devices click.
    let mut levels: Vec<f32> = mono[mono.len().min(rate as usize / 4)..]
        .chunks_exact(frame)
        .map(|f| (f.iter().map(|s| s * s).sum::<f32>() / frame as f32).sqrt())
        .collect();
    levels.sort_by(f32::total_cmp);
    let Some(at) = levels.len().checked_sub(LEAST_FRAMES) else {
        return !levels.is_empty();
    };
    // In a short take there may be hardly anything but speech.
    levels[at] > 0.001 && (levels.len() < 20 || levels[at] > levels[levels.len() / 5] * 2.0)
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
            if pause.look(Some(level(at)), Duration::from_secs_f32(at)) {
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
        assert!((3.35..3.55).contains(&at), "{at}");
    }

    #[test]
    fn a_knock_on_the_table_is_not_a_word() {
        let knock = |t: f32| (1.0..1.05).contains(&t) || (2.0..2.05).contains(&t);
        let (at, heard) = stops_at(|t| if knock(t) { 0.5 } else { 0.004 });
        assert!(!heard);
        assert!((3.9..4.2).contains(&at), "{at}");
        // A short word is.
        assert!(stops_at(|t| if (1.0..1.15).contains(&t) { 0.5 } else { 0.004 }).1);
    }

    #[test]
    fn speaking_again_ends_the_short_pause() {
        let mut pause = Pause::default();
        let mut quiet = |from: u64, to: u64, level: f32| {
            for ms in (from..to).step_by(20) {
                pause.look(Some(level), Duration::from_millis(ms));
            }
            pause.quiet(Duration::from_millis(to - 20))
        };
        assert_eq!(quiet(0, 1000, 0.004), Duration::ZERO);
        assert_eq!(quiet(1000, 1500, 0.3), Duration::ZERO);
        assert!(quiet(1500, 1900, 0.004) >= Pause::SHORT);
        assert!(quiet(1900, 2000, 0.3) < Pause::SHORT);
    }

    #[test]
    fn a_pending_text_is_given_up_when_dropped() {
        // Fails to load: every job gets the reason.
        let worker = Worker::start(|| Err("broken".into()), "de".into(), Vec::new());
        let take = || Take {
            samples: vec![0.1; 16],
            sample_rate: RATE,
            channels: 1,
        };
        let mut first = worker.ask(take());
        let text = first.look(Duration::from_secs(5)).cloned();
        assert_eq!(text, Some(Err("broken".into())));
        let second = worker.ask(take());
        let stop = Arc::clone(&second.stop);
        drop(second);
        assert!(stop.load(Ordering::Relaxed));
    }

    #[test]
    fn only_the_spoken_part_goes_to_the_model() {
        let second = RATE as usize;
        let mut pcm = vec![0.001; second * 4];
        for (i, s) in pcm[second * 2..second * 2 + second / 2]
            .iter_mut()
            .enumerate()
        {
            *s = (i as f32 * 0.3).sin() * 0.5;
        }
        let part = spoken_part(&pcm);
        assert_eq!(peak(part), peak(&pcm));
        let secs = part.len() as f32 / RATE as f32;
        assert!((1.0..1.2).contains(&secs), "{secs}");
        // All of it is speech, or none.
        assert_eq!(spoken_part(&[0.5; 100]).len(), 100);
        assert_eq!(spoken_part(&[0.0; 5000]).len(), 5000);
        assert!(spoken_part(&[]).is_empty());
    }

    #[test]
    fn silence_is_told_from_a_word() {
        let noise = |i: usize| ((i * 7919 % 1000) as f32 / 500.0 - 1.0) * 0.01;
        let room: Vec<f32> = (0..48_000 * 3).map(noise).collect();
        assert!(!has_voice(&room, 48_000));
        assert!(!has_voice(&vec![0.0; 48_000 * 3], 48_000));
        assert!(!has_voice(&[], 48_000));
        let mut word = room;
        for (i, s) in word[60_000..70_000].iter_mut().enumerate() {
            *s += (i as f32 * 0.05).sin() * 0.06;
        }
        assert!(has_voice(&word, 48_000));
    }

    #[test]
    fn some_cores_are_left_for_the_rest() {
        assert_eq!([1, 2, 4, 8, 32].map(threads_for), [1, 2, 3, 6, 6]);
    }

    #[test]
    fn a_name_ends_the_search_sooner() {
        let names = ["Air Horn".to_string(), String::new()];
        assert!(is_name("air horn", &names));
        assert!(!is_name("air", &names));
        assert!(!is_name("", &names));
    }

    #[test]
    fn a_noisy_room_is_not_taken_for_speech() {
        let (at, heard) = stops_at(|t| if t < 0.2 { 0.9 } else { 0.05 });
        assert!(!heard, "the click of the device or the noise counted");
        assert!((3.9..4.2).contains(&at), "{at}");

        let (at, heard) = stops_at(|t| if (1.0..2.0).contains(&t) { 0.4 } else { 0.05 });
        assert!(heard);
        assert!((2.85..3.05).contains(&at), "{at}");
    }

    #[test]
    fn listening_ends_even_when_the_speaker_does_not() {
        let gap = |t: f32| t < 0.5 || t % 1.0 < 0.1;
        let (at, heard) = stops_at(|t| if gap(t) { 0.004 } else { 0.3 });
        assert!(heard);
        assert!((14.9..15.1).contains(&at), "{at}");
        // A hum that sets in is not speech for long.
        assert!(stops_at(|t| if t < 0.5 { 0.004 } else { 0.3 }).0 < 5.0);
    }

    #[test]
    fn a_microphone_with_a_noise_gate_is_heard() {
        // Nothing at all between the words, and a loud beginning.
        let word = |t: f32| (1.0..1.5).contains(&t);
        let (at, heard) = stops_at(|t| if word(t) { 0.3 } else { 0.0 });
        assert!(heard);
        assert!((2.35..2.55).contains(&at), "{at}");
        assert!(!stops_at(|_| 0.0).1);
        // A device that delivers nothing.
        let mut pause = Pause::default();
        assert!(!pause.look(None, Duration::from_secs(1)));
        assert!(pause.look(None, Duration::from_secs(4)));
        assert!(!pause.heard());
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
        let runtime = (kind != Kind::Whisper)
            .then(|| crate::onnx::load(var("ORT_DYLIB_PATH").as_ref()).unwrap());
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
            let mut model =
                Model::load(kind, &files, language_of(locale), runtime.as_ref()).unwrap();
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
                let text = model
                    .transcribe(&pcm, language_of(locale), &hints, &Default::default())
                    .unwrap();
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
