//! Runs a model over audio: block after block, on the processor or on the
//! graphics card.
//!
//! No list tells which cards compute a model right. A driver can be too old,
//! leave out a step or give back wrong numbers without an error, so a card has
//! to prove itself once for each model: both compute the same block, and the
//! card is used only when it comes to the same as the processor. What came out
//! is noted beside the model ([`Notes`]). When the card fails later on, the
//! processor takes over with the block the card was at.

use ort::session::{RunOptions, Session};
use serde::Deserialize;
use std::borrow::Cow;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

use super::layout::{Plan, Sum};
use super::models::Model;
use super::notes::{Notes, Pace, Verdict};
use super::stft::Stft;
use super::{demucs, graph, roformer, RATE};
use crate::onnx::{text, Runtime};

/// Where to compute, as the user has set it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Device {
    /// On the graphics card when that is faster.
    #[default]
    Auto,
    /// On the graphics card whenever it computes right.
    Gpu,
    Cpu,
}

/// How to separate.
pub struct Options {
    pub model: Model,
    pub device: Device,
    /// Threads on the processor.
    pub threads: usize,
    /// Frames in a block of BS-RoFormer at the most, see [`longest_block`].
    pub most_frames: usize,
}

/// What a separation works on: interleaved samples.
pub struct Audio<'a> {
    pub samples: &'a [f32],
    pub sample_rate: u32,
    pub channels: u16,
}

/// The longest block to use on a graphics card, 6 seconds. It takes up to
/// 4.5 GB there.
const CARD_FRAMES: usize = 601;

/// Memory the app takes at the peak of a run of BS-RoFormer, in bytes, rounded
/// up: for each frame in the block, and besides.
/// `models_keep_to_their_memory` measures it.
const ROFORMER_MEMORY: (u64, u64) = (10_500_000, 400_000_000);
/// The same for Demucs, whose block has one length.
const DEMUCS_MEMORY: u64 = 3_000_000_000;

/// How many frames a block may have with `free` bytes of memory free, for
/// audio that itself takes `audio` bytes: as many as leave half of the memory
/// to everything else, and the fewest in any case. `Err` with the bytes needed
/// when there is not enough even for those. A system that does not tell what
/// is free (0) gets the fewest. Says nothing for Demucs but whether the memory
/// is enough.
pub fn longest_block(model: Model, free: u64, audio: u64) -> Result<usize, u64> {
    let (each, fixed) = ROFORMER_MEMORY;
    let least = match model {
        Model::Roformer => fixed + each * roformer::FEWEST_FRAMES as u64,
        Model::Demucs => DEMUCS_MEMORY,
    };
    if free != 0 && least + audio > free {
        return Err(least + audio);
    }
    let roomy = (free / 2).saturating_sub(audio + fixed) / each;
    Ok((roomy as usize).clamp(roformer::FEWEST_FRAMES, roformer::MODEL_FRAMES))
}

/// What [`separate_vocals`] fails with after [`cancel_separation`]. The
/// frontend shows nothing for an error with this word.
const CANCELLED: &str = "cancelled";

/// One `stems_progress` event.
#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    stage: &'static str,
    percent: f64,
    message: String,
    /// Where `percent` will be after the block the model is at now.
    #[serde(skip_serializing_if = "Option::is_none")]
    next_percent: Option<f64>,
    /// Seconds the block takes, and the whole rest. During the first block
    /// both go by [`Notes`]; without any from an earlier separation the rest
    /// stays open.
    #[serde(skip_serializing_if = "Option::is_none")]
    block_seconds: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    seconds_left: Option<f64>,
    /// Whether the graphics card computes.
    on_card: bool,
}

impl Progress {
    pub fn stage(stage: &'static str, percent: f64, message: impl Into<String>) -> Self {
        Self {
            stage,
            percent,
            message: message.into(),
            next_percent: None,
            block_seconds: None,
            seconds_left: None,
            on_card: false,
        }
    }

    /// `done` of `total` blocks are through. The next one takes `this`
    /// seconds, and every one after it `each`.
    fn blocks(done: usize, total: usize, this: f64, each: f64) -> Self {
        let percent = |blocks: usize| blocks as f64 / total.max(1) as f64 * 100.0;
        let left = total - done;
        Self {
            next_percent: Some(percent((done + 1).min(total))),
            block_seconds: Some(this),
            seconds_left: Some(if left == 0 {
                0.0
            } else {
                this + each * (left - 1) as f64
            }),
            ..Self::stage(
                "infer",
                percent(done),
                format!("Separating… {done}/{total}"),
            )
        }
    }

    pub fn emit(self, app: &AppHandle) {
        let _ = app.emit("stems_progress", self);
    }
}

/// A separation that can be stopped, at once and not only after the block it
/// is at.
struct Run {
    options: RunOptions,
    cancelled: AtomicBool,
}

static RUNNING: Mutex<Option<Arc<Run>>> = Mutex::new(None);

/// Stops the separation that is running. [`separate_vocals`] then fails with
/// `cancelled`. Does nothing when none is running.
pub fn cancel_separation() {
    if let Ok(running) = RUNNING.lock() {
        if let Some(run) = running.as_ref() {
            run.cancelled.store(true, Ordering::SeqCst);
            let _ = run.options.terminate();
        }
    }
}

/// Makes a separation known to [`cancel_separation`] for as long as it lives.
struct Cancellable(Arc<Run>);

impl Cancellable {
    /// Takes the runtime because nothing of `ort` may be used before it is
    /// loaded.
    fn new(_: &Runtime) -> Result<Self, String> {
        let run = Arc::new(Run {
            options: RunOptions::new().map_err(text)?,
            cancelled: AtomicBool::new(false),
        });
        *RUNNING.lock().map_err(text)? = Some(run.clone());
        Ok(Self(run))
    }
}

impl Drop for Cancellable {
    fn drop(&mut self) {
        if let Ok(mut running) = RUNNING.lock() {
            *running = None;
        }
    }
}

impl Run {
    fn check(&self) -> Result<(), String> {
        if self.cancelled.load(Ordering::SeqCst) {
            return Err(CANCELLED.into());
        }
        Ok(())
    }

    /// Does `work`, and stops what it computes after `limit`. The flag says
    /// whether that happened.
    fn within<T>(&self, limit: Option<Duration>, work: impl FnOnce() -> T) -> (T, bool) {
        let Some(limit) = limit else {
            return (work(), false);
        };
        let late = AtomicBool::new(false);
        let result = std::thread::scope(|scope| {
            let (through, wait) = mpsc::channel::<()>();
            let late = &late;
            scope.spawn(move || {
                if wait.recv_timeout(limit) == Err(mpsc::RecvTimeoutError::Timeout) {
                    late.store(true, Ordering::SeqCst);
                    let _ = self.options.terminate();
                }
            });
            let result = work();
            drop(through);
            result
        });
        let late = late.into_inner();
        if late {
            // The runs after this one are not late.
            let _ = self.options.unterminate();
        }
        (result, late)
    }
}

/// Threads to compute with when the user has not set a number: every core but
/// one, which is left for the window and for sounds that play. Two threads on
/// one core take longer than one.
pub fn usual_threads() -> usize {
    cores().saturating_sub(1).max(1)
}

/// Cores of the processor, not counting the ones that only seem to be one.
pub fn cores() -> usize {
    sysinfo::System::physical_core_count()
        .or_else(|_| std::thread::available_parallelism().map(usize::from))
        .unwrap_or(2)
}

/// Separate vocals from interleaved PCM. Returns the vocals interleaved at
/// the rate and with the channel count of `audio`, and exactly as long: the
/// caller puts them in the place of what it handed in, or takes them away from
/// it sample by sample.
///
/// Reports each step as a `stems_progress` event. The model is in memory only
/// as long as this runs; loading it takes about a second.
pub fn separate_vocals(
    app: &AppHandle,
    audio: &Audio,
    options: &Options,
) -> Result<Vec<f32>, String> {
    let path = options.model.path(&super::models::models_dir(app)?);
    let runtime = crate::onnx::ready(app)?;
    separate(&runtime, &path, audio, options, &mut |progress| {
        progress.emit(app);
    })
}

fn separate(
    runtime: &Runtime,
    path: &Path,
    audio: &Audio,
    options: &Options,
    tell: &mut dyn FnMut(Progress),
) -> Result<Vec<f32>, String> {
    let run = Cancellable::new(runtime)?;
    tell(Progress::stage("load", 0.0, "Loading the model…"));
    // Nothing but the published file goes into the runtime.
    let file = options.model.file().read_verified(path)?;
    let mut mix = to_stereo_441(audio.samples, audio.sample_rate, audio.channels)?;
    if mix[0].is_empty() {
        return Ok(Vec::new());
    }
    let loudness = (options.model == Model::Demucs).then(|| demucs::Loudness::even_out(&mut mix));

    let mut notes = Notes::load(path, options.threads, &runtime.gpu_name());
    let card = use_card(options.device, runtime.has_gpu(), &notes, |most| {
        let plan = plan(options.model, mix[0].len(), options.most_frames.min(most));
        (plan.starts.len(), plan.seconds())
    });
    let most = match card {
        UseCard::No => options.most_frames,
        _ => options.most_frames.min(CARD_FRAMES),
    };
    let plan = plan(options.model, mix[0].len(), most);
    let work = Work {
        runtime,
        model: options.model,
        file: &file,
        plan: &plan,
        threads: options.threads,
        mix: &mix,
        run: &run.0,
        path,
    };
    let vocals = work.do_all(card, options.device, &mut notes, tell);
    // One that was stopped has measured something as well.
    notes.save(path);
    let mut vocals = vocals?;
    if let Some(loudness) = loudness {
        loudness.restore(&mut vocals);
    }
    let frames = audio.samples.len() / audio.channels.max(1) as usize;
    let vocals = from_stereo_441(vocals, audio.sample_rate, audio.channels, frames)?;
    tell(Progress::stage("done", 100.0, "Done"));
    Ok(vocals)
}

fn plan(model: Model, length: usize, most_frames: usize) -> Plan {
    match model {
        Model::Roformer => roformer::plan(length, most_frames),
        Model::Demucs => demucs::plan(length),
    }
}

/// What the graphics card has to do with a separation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum UseCard {
    No,
    Yes,
    /// It computes the first block like the processor does, to see whether it
    /// can.
    Try,
}

/// `blocks` gives the number of blocks and the seconds in one of them, with so
/// many frames at the most.
fn use_card(
    device: Device,
    has_card: bool,
    notes: &Notes,
    blocks: impl Fn(usize) -> (usize, f64),
) -> UseCard {
    if device == Device::Cpu || !has_card {
        return UseCard::No;
    }
    match notes.verdict() {
        None => UseCard::Try,
        // The user wants to wait for it.
        Some(Verdict::Slow) if device == Device::Gpu => UseCard::Try,
        Some(Verdict::Right) if device == Device::Gpu => UseCard::Yes,
        Some(Verdict::Right) => {
            let takes = |pace: Option<Pace>, most: usize| {
                let (count, seconds) = blocks(most);
                pace.map_or(f64::INFINITY, |pace| pace.total(count, seconds))
            };
            let card = takes(notes.card, CARD_FRAMES);
            match card <= takes(notes.processor, roformer::MODEL_FRAMES) {
                true => UseCard::Yes,
                false => UseCard::No,
            }
        }
        Some(_) => UseCard::No,
    }
}

/// The model in memory, for blocks of one length.
struct Separator {
    model: Model,
    session: Session,
    stft: Stft,
}

impl Separator {
    fn vocals(&mut self, block: [&[f32]; 2], run: &RunOptions) -> Result<[Vec<f32>; 2], String> {
        match self.model {
            Model::Roformer => roformer::vocals(&mut self.session, &self.stft, block, run),
            Model::Demucs => demucs::vocals(&mut self.session, &self.stft, block, run),
        }
    }
}

/// How much louder than the difference the processor's vocals have to be for
/// the card's to count as the same, in decibels. A card that computes right
/// gets to 25 and more with BS-RoFormer, where the processor rounds to 8 bits,
/// and a wrong one to about 0.
const SAME: f32 = 18.0;
/// Vocals this much quieter than the mix say nothing about the card: with no
/// voice in the audio a card that gives back nothing would be right.
const TOO_QUIET: f32 = -30.0;

/// What a separation consists of, apart from how it goes.
struct Work<'a> {
    runtime: &'a Runtime,
    model: Model,
    /// The published file, checked. Not its path: see
    /// [`crate::modelfile::ModelFile::read_verified`].
    file: &'a [u8],
    plan: &'a Plan,
    threads: usize,
    mix: &'a [Vec<f32>; 2],
    run: &'a Run,
    path: &'a Path,
}

impl Work<'_> {
    fn load(&self, on_card: bool) -> Result<Separator, String> {
        self.run.check()?;
        let mut builder = if on_card {
            self.runtime.on_graphics_card(self.threads)?
        } else {
            self.runtime.on_processor(self.threads)?
        };
        // Without the memory pattern and the arena, tensors go back to the
        // system as soon as they are done with.
        builder = builder
            .with_memory_pattern(false)
            .map_err(text)?
            .with_execution_providers([ort::ep::CPU::default().with_arena_allocator(false).build()])
            .map_err(text)?;
        let (stft, file) = match self.model {
            Model::Roformer => {
                let frames = roformer::frames(self.plan.block);
                (
                    roformer::stft(),
                    Cow::Owned(graph::shorten(self.file, frames)?),
                )
            }
            Model::Demucs => {
                builder = builder.with_dimension_override("batch", 1).map_err(text)?;
                (demucs::stft(), Cow::Borrowed(self.file))
            }
        };
        let file = if on_card {
            // Unpacks the weights once, when the model is loaded.
            builder = builder.with_quant_qdq(false).map_err(text)?;
            Cow::Owned(graph::for_graphics_card(&file)?)
        } else {
            file
        };
        let session = builder
            .commit_from_memory(&file)
            .map_err(|e| format!("The model could not be loaded: {e}"))?;
        self.run.check()?;
        Ok(Separator {
            model: self.model,
            session,
            stft,
        })
    }

    fn compute(&self, separator: &mut Separator, start: isize) -> Result<[Vec<f32>; 2], String> {
        self.run.check()?;
        let [left, right] = [0, 1].map(|c| self.plan.cut(&self.mix[c], start));
        let vocals = separator.vocals([&left, &right], &self.run.options);
        // The runtime has no error of its own for a run that was stopped.
        self.run.check()?;
        vocals
    }

    fn do_all(
        &self,
        card: UseCard,
        device: Device,
        notes: &mut Notes,
        tell: &mut dyn FnMut(Progress),
    ) -> Result<[Vec<f32>; 2], String> {
        let mut sum = Sum::new(self.plan);
        let mut todo = self.plan.starts.as_slice();
        let total = todo.len();
        let mut on_card = card == UseCard::Yes;
        if card == UseCard::Try {
            tell(self.first_progress(total, notes.processor));
            let first = self.try_card(todo[0], device, notes, tell)?;
            sum.add(todo[0], &first);
            todo = &todo[1..];
            on_card = use_card(device, true, notes, |_| (todo.len(), self.plan.seconds()))
                == UseCard::Yes;
        }
        if on_card {
            notes.card_begins();
            notes.save(self.path);
            let result = self.do_some(true, &mut todo, &mut sum, notes, tell);
            notes.card_is_through();
            match result {
                Err(e) if e != CANCELLED => {
                    eprintln!("The graphics card could not go on: {e}");
                    notes.set_verdict(Verdict::Failed);
                }
                result => result?,
            }
        }
        // All of it, or what the card has left over.
        self.do_some(false, &mut todo, &mut sum, notes, tell)?;
        Ok(sum.finish())
    }

    /// Before anything is known for this separation.
    fn first_progress(&self, total: usize, known: Option<Pace>) -> Progress {
        let pace = known.unwrap_or_else(|| Pace::supposed(self.model, self.threads));
        let each = pace.per_second * self.plan.seconds();
        let mut progress = Progress::blocks(0, total, pace.start + each, each);
        if known.is_none() {
            progress.seconds_left = None;
        }
        progress
    }

    /// Computes the blocks in `todo` and takes away from it what is done.
    fn do_some(
        &self,
        on_card: bool,
        todo: &mut &[isize],
        sum: &mut Sum,
        notes: &mut Notes,
        tell: &mut dyn FnMut(Progress),
    ) -> Result<(), String> {
        if todo.is_empty() {
            return Ok(());
        }
        let total = self.plan.starts.len();
        let known = if on_card { notes.card } else { notes.processor };
        let mut separator = self.load(on_card)?;
        let mut first = self.first_progress(todo.len(), known);
        let done_before = total - todo.len();
        if done_before > 0 {
            let each = first.block_seconds;
            first = Progress::blocks(done_before, total, each.unwrap_or(0.0), each.unwrap_or(0.0));
        }
        first.on_card = on_card;
        tell(first);

        let mut clock = Clock::new(on_card, known);
        while let Some((&start, rest)) = todo.split_first() {
            let began = Instant::now();
            let vocals = self.compute(&mut separator, start)?;
            if on_card && !vocals.iter().flatten().all(|s| s.is_finite()) {
                return Err("The graphics card gave back no numbers".into());
            }
            sum.add(start, &vocals);
            *todo = rest;
            let pace = clock.took(began.elapsed().as_secs_f64(), self.plan.seconds());
            if on_card {
                notes.card = Some(pace);
            } else {
                notes.processor = Some(pace);
            }
            let each = pace.per_second * self.plan.seconds();
            let mut progress = Progress::blocks(total - todo.len(), total, each, each);
            progress.on_card = on_card;
            tell(progress);
        }
        Ok(())
    }

    /// Lets both compute the block at `start`, notes what there is to say
    /// about the card, and gives back what the processor has computed.
    fn try_card(
        &self,
        start: isize,
        device: Device,
        notes: &mut Notes,
        tell: &mut dyn FnMut(Progress),
    ) -> Result<[Vec<f32>; 2], String> {
        let began = Instant::now();
        let mut separator = self.load(false)?;
        let mut clock = Clock::new(false, None);
        let computing = Instant::now();
        let right = self.compute(&mut separator, start)?;
        drop(separator);
        notes.processor = Some(clock.took(computing.elapsed().as_secs_f64(), self.plan.seconds()));

        let loud = power(self.mix, None);
        if decibels(power(&right, None), loud) < TOO_QUIET {
            return Ok(right);
        }
        tell(Progress::stage("check", 0.0, "Trying the graphics card…"));
        // Without being asked nobody waits for a card that is much slower.
        // It needs time to get going, which is over after the first block.
        let patience = began.elapsed() * 3 + Duration::from_secs(20);
        let limit = (device == Device::Auto).then_some(patience);
        notes.card_begins();
        notes.save(self.path);
        let (answer, late) = self.run.within(limit, || {
            let mut separator = self.load(true)?;
            let mut clock = Clock::new(true, None);
            let mut vocals = Default::default();
            for _ in 0..2 {
                let began = Instant::now();
                vocals = self.compute(&mut separator, start)?;
                notes.card = Some(clock.took(began.elapsed().as_secs_f64(), self.plan.seconds()));
            }
            Ok::<_, String>(vocals)
        });
        notes.card_is_through();
        self.run.check()?;
        notes.set_verdict(match answer {
            _ if late => Verdict::Slow,
            Err(e) => {
                eprintln!("The graphics card cannot compute {}: {e}", self.model.id());
                Verdict::Failed
            }
            Ok(card) => {
                let same = decibels(power(&right, None), power(&right, Some(&card)));
                // Not a number is not the same either.
                if same >= SAME {
                    Verdict::Right
                } else {
                    eprintln!("The graphics card computes something else: {same} dB");
                    Verdict::Wrong
                }
            }
        });
        notes.save(self.path);
        Ok(right)
    }
}

/// Power of the samples, or of the difference to others.
fn power(channels: &[Vec<f32>; 2], to: Option<&[Vec<f32>; 2]>) -> f32 {
    let samples = channels.iter().flatten();
    match to {
        None => samples.map(|s| s * s).sum(),
        Some(to) => samples
            .zip(to.iter().flatten())
            .map(|(a, b)| (a - b) * (a - b))
            .sum(),
    }
}

fn decibels(power: f32, to: f32) -> f32 {
    10.0 * ((power + 1e-12) / (to + 1e-12)).log10()
}

/// Works out a [`Pace`] from how long the blocks take. The first one takes
/// longer on a graphics card, which has to prepare each step once.
struct Clock {
    on_card: bool,
    known: Option<Pace>,
    first: f64,
    later: f64,
    blocks: usize,
}

impl Clock {
    fn new(on_card: bool, known: Option<Pace>) -> Self {
        Self {
            on_card,
            known,
            first: 0.0,
            later: 0.0,
            blocks: 0,
        }
    }

    /// The pace after one more block, with `seconds` of audio in each.
    fn took(&mut self, time: f64, seconds: f64) -> Pace {
        self.blocks += 1;
        if !self.on_card {
            self.later += time;
            return Pace {
                per_second: self.later / self.blocks as f64 / seconds,
                start: 0.0,
            };
        }
        let each = if self.blocks == 1 {
            self.first = time;
            // By itself it does not tell what was computing and what not.
            self.known
                .map_or(time, |known| (known.per_second * seconds).min(time))
        } else {
            self.later += time;
            self.later / (self.blocks - 1) as f64
        };
        Pace {
            per_second: each / seconds,
            start: (self.first - each).max(0.0),
        }
    }
}

fn to_stereo_441(
    samples: &[f32],
    sample_rate: u32,
    channels: u16,
) -> Result<[Vec<f32>; 2], String> {
    let ch = channels.max(1) as usize;
    let frames = samples.len() / ch;
    let mut planes = [vec![0.0f32; frames], vec![0.0f32; frames]];
    for i in 0..frames {
        if ch == 1 {
            planes[0][i] = samples[i];
            planes[1][i] = samples[i];
        } else {
            planes[0][i] = samples[i * ch];
            planes[1][i] = samples[i * ch + 1];
        }
    }

    if sample_rate as usize == RATE {
        return Ok(planes);
    }
    resample_planes(&planes, sample_rate, RATE as u32)
}

/// The model's stereo output at 44.1 kHz, brought back to `orig_sr` and
/// `orig_ch` channels and to exactly `frames` frames.
///
/// Resampling there and back does not land on the same length to the sample,
/// so the result is cut or padded with silence. Mono takes the left channel.
/// With more than two channels the first two carry the result and the
/// others are silent: the model knows nothing about them.
fn from_stereo_441(
    mut planes: [Vec<f32>; 2],
    orig_sr: u32,
    orig_ch: u16,
    frames: usize,
) -> Result<Vec<f32>, String> {
    if orig_sr as usize != RATE {
        planes = resample_planes(&planes, RATE as u32, orig_sr)?;
    }
    for plane in &mut planes {
        plane.resize(frames, 0.0);
    }
    let ch = orig_ch.max(1) as usize;
    if ch == 1 {
        let [left, _] = planes;
        return Ok(left);
    }
    let mut out = vec![0.0f32; frames * ch];
    for (frame, (left, right)) in out
        .chunks_exact_mut(ch)
        .zip(planes[0].iter().zip(&planes[1]))
    {
        frame[0] = *left;
        frame[1] = *right;
    }
    Ok(out)
}

/// Each plane resampled on its own with the resampler the rest of the app
/// uses, which gives back as many frames as the two rates call for and no
/// shift in time. The vocals are taken away from the mix sample by sample,
/// so a shift of a few samples would leave an echo instead of the music.
fn resample_planes(
    planes: &[Vec<f32>; 2],
    from_sr: u32,
    to_sr: u32,
) -> Result<[Vec<f32>; 2], String> {
    let resample = |plane: &[f32]| crate::audio::pcm::resample_mono(plane, from_sr, to_sr);
    Ok([resample(&planes[0])?, resample(&planes[1])?])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(frames: usize, rate: u32, channels: usize) -> Vec<f32> {
        (0..frames)
            .flat_map(|i| {
                let t = i as f32 / rate as f32;
                (0..channels)
                    .map(move |c| (t * 440.0 * (c + 1) as f32 * std::f32::consts::TAU).sin() * 0.5)
            })
            .collect()
    }

    #[test]
    fn the_way_to_the_model_and_back_keeps_length_and_channels() {
        for (rate, channels, frames) in [
            (48_000, 2, 48_001),
            (22_050, 1, 10_007),
            (44_100, 2, 5_000),
            (96_000, 6, 9_999),
        ] {
            let input = sine(frames, rate, channels);
            let planes = to_stereo_441(&input, rate, channels as u16).unwrap();
            let back = from_stereo_441(planes, rate, channels as u16, frames).unwrap();
            assert_eq!(back.len(), input.len(), "{rate} Hz, {channels} channels");
        }
    }

    #[test]
    fn a_round_trip_through_the_model_rate_does_not_shift_the_audio() {
        let frames = 24_000;
        let input = sine(frames, 48_000, 2);
        let planes = to_stereo_441(&input, 48_000, 2).unwrap();
        let back = from_stereo_441(planes, 48_000, 2, frames).unwrap();
        // Away from the edges the tone comes back where it was: taking it
        // from the original leaves next to nothing.
        let worst = (2_000..frames * 2 - 2_000)
            .map(|i| (input[i] - back[i]).abs())
            .fold(0.0f32, f32::max);
        assert!(worst < 0.02, "largest difference {worst}");
    }

    #[test]
    fn channels_the_model_does_not_know_come_back_silent() {
        let planes = || [vec![0.25f32; 100], vec![-0.25f32; 100]];
        let out = from_stereo_441(planes(), RATE as u32, 4, 100).unwrap();
        assert_eq!(out.len(), 400);
        assert!(out
            .as_chunks()
            .0
            .iter()
            .all(|f| f == &[0.25, -0.25, 0.0, 0.0]));
        let mono = from_stereo_441(planes(), RATE as u32, 1, 120).unwrap();
        assert_eq!(mono.len(), 120);
    }

    #[test]
    fn a_progress_event_tells_the_rest_of_the_time() {
        let first = Progress::blocks(0, 4, 12.0, 10.0);
        assert_eq!((first.percent, first.next_percent), (0.0, Some(25.0)));
        assert_eq!(first.seconds_left, Some(42.0));
        let last = Progress::blocks(4, 4, 10.0, 10.0);
        assert_eq!((last.percent, last.next_percent), (100.0, Some(100.0)));
        assert_eq!(last.seconds_left, Some(0.0));
    }

    const GB: u64 = 1_000_000_000;

    #[test]
    fn the_block_gets_shorter_with_the_memory_that_is_free() {
        let frames = |free, audio| longest_block(Model::Roformer, free, audio);
        assert_eq!(frames(64 * GB, 0), Ok(801));
        assert_eq!(frames(18 * GB, 0), Ok(801));
        assert_eq!(frames(9 * GB, 0), Ok(390));
        assert_eq!(frames(3 * GB, 0), Ok(201));
        let (each, fixed) = ROFORMER_MEMORY;
        assert_eq!(frames(2 * GB, 0), Err(each * 201 + fixed));
        // Long audio counts as well.
        assert_eq!(frames(3 * GB, GB), Err(each * 201 + fixed + GB));
        // A system that does not tell.
        assert_eq!(frames(0, GB), Ok(201));
        assert!(longest_block(Model::Demucs, 4 * GB, 0).is_ok());
        assert_eq!(longest_block(Model::Demucs, 2 * GB, 0), Err(DEMUCS_MEMORY));
    }

    #[test]
    fn the_card_is_used_when_it_is_right_and_worth_it() {
        let dir = tempfile::tempdir().unwrap();
        let mut notes = Notes::load(&dir.path().join("m"), 4, "Card");
        let blocks = |_| (2, 8.0);
        let ask = |device, notes: &Notes| use_card(device, true, notes, blocks);
        assert_eq!(ask(Device::Auto, &notes), UseCard::Try);
        assert_eq!(ask(Device::Cpu, &notes), UseCard::No);
        assert_eq!(use_card(Device::Gpu, false, &notes, blocks), UseCard::No);

        notes.set_verdict(Verdict::Slow);
        assert_eq!(ask(Device::Auto, &notes), UseCard::No);
        assert_eq!(ask(Device::Gpu, &notes), UseCard::Try);
        for bad in [Verdict::Wrong, Verdict::Failed, Verdict::Crashed] {
            notes.set_verdict(bad);
            assert_eq!(ask(Device::Gpu, &notes), UseCard::No);
        }

        notes.set_verdict(Verdict::Right);
        let pace = |per_second, start| Some(Pace { per_second, start });
        notes.processor = pace(1.0, 0.0);
        notes.card = pace(0.1, 10.0);
        // 11.6 seconds on the card, 16 on the processor.
        assert_eq!(ask(Device::Auto, &notes), UseCard::Yes);
        // Getting going is not worth it for less.
        let short = use_card(Device::Auto, true, &notes, |_| (1, 8.0));
        assert_eq!(short, UseCard::No);
        assert_eq!(
            use_card(Device::Gpu, true, &notes, |_| (1, 8.0)),
            UseCard::Yes
        );
    }

    #[test]
    fn getting_going_is_told_apart_from_computing() {
        let mut clock = Clock::new(true, None);
        assert_eq!(clock.took(9.0, 2.0).per_second, 4.5);
        let pace = clock.took(1.0, 2.0);
        assert_eq!((pace.per_second, pace.start), (0.5, 8.0));
        // With one block only, what is known from before tells them apart.
        let pace = Clock::new(true, Some(pace)).took(7.0, 2.0);
        assert_eq!((pace.per_second, pace.start), (0.5, 6.0));
        let mut clock = Clock::new(false, None);
        clock.took(3.0, 2.0);
        assert_eq!(clock.took(5.0, 2.0).per_second, 2.0);
    }

    // ── With the real models ──────────────────────────────────────────────────
    //
    // SN_MODELS=<app data>/models cargo test --release --features stems \
    //     real_ -- --ignored --nocapture --test-threads 1
    //
    // `SN_VOICE` and `SN_MUSIC` name WAV files, 44.1 kHz stereo, to measure the
    // quality with.

    fn runtime() -> Runtime {
        let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("onnxruntime");
        crate::onnx::load(&folder.join("libonnxruntime.so")).unwrap()
    }

    fn model_path(model: Model) -> std::path::PathBuf {
        model.path(std::env::var("SN_MODELS").expect("SN_MODELS").as_ref())
    }

    fn voice_and_music(seconds: f32) -> [Vec<f32>; 2] {
        let length = (seconds * RATE as f32) as usize * 2;
        ["SN_VOICE", "SN_MUSIC"].map(|name| {
            let mut samples = match std::env::var(name) {
                Ok(path) => crate::audio::pcm::decode_file(&path).unwrap().0,
                Err(_) => sine(length / 2, RATE as u32, 2),
            };
            // Longer than the file: over and over.
            while samples.len() < length {
                samples.extend_from_within(..samples.len().min(length - samples.len()));
            }
            samples.truncate(length);
            samples
        })
    }

    /// Separates and prints how long it took and how good it is.
    fn measure(model: Model, device: Device, seconds: f32, most_frames: usize) -> f32 {
        let [voice, music] = voice_and_music(seconds);
        let mix: Vec<f32> = voice.iter().zip(&music).map(|(v, m)| v + m).collect();
        let audio = Audio {
            samples: &mix,
            sample_rate: RATE as u32,
            channels: 2,
        };
        let options = Options {
            model,
            device,
            threads: usual_threads(),
            most_frames,
        };
        let mut steps = Vec::new();
        let began = Instant::now();
        let vocals = separate(
            &runtime(),
            &model_path(model),
            &audio,
            &options,
            &mut |progress| {
                steps.push(format!(
                    "{}{}",
                    progress.stage,
                    ["", "*"][usize::from(progress.on_card)]
                ));
            },
        )
        .unwrap();
        assert_eq!(vocals.len(), mix.len());
        let power = |s: &mut dyn Iterator<Item = f32>| s.map(|s| s * s).sum::<f32>();
        let noise = power(&mut voice.iter().zip(&vocals).map(|(a, b)| a - b));
        let sdr = decibels(power(&mut voice.iter().copied()), noise);
        println!(
            "{model:?} {device:?} {seconds} s, {most_frames} frames: {:.1} s, {sdr:.2} dB, {}",
            began.elapsed().as_secs_f32(),
            steps.join(" ")
        );
        sdr
    }

    /// Most memory this process had since the last call, in bytes.
    #[cfg(target_os = "linux")]
    fn peak_memory() -> u64 {
        let status = std::fs::read_to_string("/proc/self/status").unwrap();
        let line = status.lines().find(|l| l.starts_with("VmHWM")).unwrap();
        let kib = line.split_whitespace().nth(1).unwrap();
        std::fs::write("/proc/self/clear_refs", "5").unwrap();
        kib.parse::<u64>().unwrap() * 1024
    }

    #[test]
    #[ignore = "needs the models and up to 9 GB of memory"]
    #[cfg(target_os = "linux")]
    fn real_models_keep_to_their_memory() {
        let (each, fixed) = ROFORMER_MEMORY;
        for (model, frames) in [
            (Model::Demucs, 801),
            (Model::Roformer, 201),
            (Model::Roformer, 401),
            (Model::Roformer, 801),
        ] {
            peak_memory();
            // Fills one block.
            measure(
                model,
                Device::Cpu,
                (frames - 1) as f32 / 100.0 - 0.5,
                frames,
            );
            let peak = peak_memory();
            println!("  {:.2} GB", peak as f64 / 1e9);
            let allowed = match model {
                Model::Roformer => fixed + each * frames as u64,
                Model::Demucs => DEMUCS_MEMORY,
            };
            assert!(peak < allowed, "{peak} bytes");
        }
    }

    #[test]
    #[ignore = "needs the models"]
    fn real_clips_are_separated() {
        for model in Model::ALL {
            for seconds in [2.0, 5.0, 12.0] {
                measure(model, Device::Cpu, seconds, roformer::MODEL_FRAMES);
            }
        }
    }

    /// Without a card, Mesa's `lavapipe` stands in for one: it computes the
    /// same steps, only slowly.
    #[test]
    #[ignore = "needs the models and a graphics card"]
    fn real_card_computes_the_same() {
        assert!(runtime().has_gpu());
        for model in Model::ALL {
            let notes = model_path(model).with_file_name("notes.json");
            std::fs::remove_file(&notes).ok();
            measure(model, Device::Gpu, 2.0, roformer::MODEL_FRAMES);
            println!("{}", std::fs::read_to_string(&notes).unwrap());
            let on_card = measure(model, Device::Gpu, 2.0, roformer::MODEL_FRAMES);
            let on_processor = measure(model, Device::Cpu, 2.0, roformer::MODEL_FRAMES);
            assert!((on_card - on_processor).abs() < 0.5);
        }
    }

    #[test]
    #[ignore = "needs the models"]
    fn real_separations_can_be_stopped_in_the_middle_of_a_block() {
        for model in Model::ALL {
            std::thread::spawn(|| {
                while RUNNING.lock().unwrap().is_none() {
                    std::thread::sleep(Duration::from_millis(20));
                }
                std::thread::sleep(Duration::from_millis(1_800));
                cancel_separation();
            });
            let mix = sine(RATE * 30, RATE as u32, 2);
            let audio = Audio {
                samples: &mix,
                sample_rate: RATE as u32,
                channels: 2,
            };
            let options = Options {
                model,
                device: Device::Cpu,
                threads: usual_threads(),
                most_frames: roformer::MODEL_FRAMES,
            };
            let began = Instant::now();
            let result = separate(
                &runtime(),
                &model_path(model),
                &audio,
                &options,
                &mut |_| {},
            );
            assert_eq!(result.unwrap_err(), CANCELLED);
            assert!(began.elapsed().as_secs_f32() < 4.0);
        }
    }
}
