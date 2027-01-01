//! ONNX Runtime inference + chunked overlap-add for BS-RoFormer.

use crate::onnx::Loaded;
use ort::ep::CPU;
use ort::session::run_options::RunOptions;
use ort::session::Session;
use ort::value::Tensor;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tauri::{AppHandle, Emitter};

use super::stft::{apply_mask, pack_stereo_input, reflect_index, StftEngine};
use super::{model_file_path, Block, FREQ_BINS, HOP_LENGTH, NUM_OVERLAP, SAMPLE_RATE};

/// How fast this computer separates, in seconds for one STFT frame. Kept in a
/// small file beside the model, so that the next separation can tell from its
/// start how long it takes.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Pace {
    frame_seconds: f64,
    /// Whether it was measured here, and not only supposed.
    measured: bool,
}

impl Pace {
    /// Good enough to move the progress bar during the very first block.
    fn supposed(threads: usize) -> Self {
        Self {
            frame_seconds: 0.24 / threads.max(1) as f64,
            measured: false,
        }
    }

    fn file(model: &Path) -> PathBuf {
        model.with_file_name("pace.txt")
    }

    fn load(model: &Path) -> Option<Self> {
        let text = std::fs::read_to_string(Self::file(model)).ok()?;
        let frame_seconds: f64 = text.trim().parse().ok()?;
        // A file that was tampered with must not end up as "NaN seconds left".
        (1e-5..100.0).contains(&frame_seconds).then_some(Self {
            frame_seconds,
            measured: true,
        })
    }

    /// Only an estimate hangs on it: a folder that cannot be written to is no
    /// reason to fail.
    fn save(self, model: &Path) {
        let _ = std::fs::write(Self::file(model), self.frame_seconds.to_string());
    }
}

/// What [`separate_vocals`] fails with after [`cancel_separation`]. The
/// frontend shows nothing for an error with this word.
const CANCELLED: &str = "cancelled";

/// The separation that is running, to stop it.
static RUNNING: Mutex<Option<Arc<RunOptions>>> = Mutex::new(None);

/// One `stems_progress` event.
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    stage: &'static str,
    percent: f64,
    message: String,
    /// Where `percent` will be after the block the model is at now.
    #[serde(skip_serializing_if = "Option::is_none")]
    next_percent: Option<f64>,
    /// Seconds one block takes, and the whole rest. During the first block
    /// both go by [`Pace`]; without one from an earlier separation the rest
    /// stays open.
    #[serde(skip_serializing_if = "Option::is_none")]
    block_seconds: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    seconds_left: Option<f64>,
}

impl Progress {
    fn stage(stage: &'static str, percent: f64, message: impl Into<String>) -> Self {
        Self {
            stage,
            percent,
            message: message.into(),
            next_percent: None,
            block_seconds: None,
            seconds_left: None,
        }
    }

    /// `done` of `total` blocks are through, and one takes `per_block` seconds.
    fn blocks(done: usize, total: usize, per_block: f64) -> Self {
        let percent = |blocks: usize| blocks as f64 / total.max(1) as f64 * 100.0;
        Self {
            next_percent: Some(percent((done + 1).min(total))),
            block_seconds: Some(per_block),
            seconds_left: Some(per_block * (total - done) as f64),
            ..Self::stage(
                "infer",
                percent(done),
                format!("Separating… {done}/{total}"),
            )
        }
    }

    fn emit(self, app: &AppHandle) {
        let _ = app.emit("stems_progress", self);
    }
}

/// Stops the separation that is running, at once and not only after the block
/// it is at. [`separate_vocals`] then fails with `cancelled`. Does nothing
/// when none is running.
pub fn cancel_separation() {
    if let Ok(running) = RUNNING.lock() {
        if let Some(run) = running.as_ref() {
            let _ = run.terminate();
        }
    }
}

/// Makes a separation known to [`cancel_separation`] for as long as it lives.
struct Cancellable(Arc<RunOptions>);

impl Cancellable {
    fn new(_: Loaded) -> Result<Self, String> {
        let run = Arc::new(RunOptions::new().map_err(|e| e.to_string())?);
        *RUNNING.lock().map_err(|e| e.to_string())? = Some(run.clone());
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

/// Threads the model computes with: every core but one, which is left for the
/// window and for sounds that play.
fn threads() -> usize {
    let cores = sysinfo::System::physical_core_count()
        .or_else(|_| std::thread::available_parallelism().map(usize::from))
        .unwrap_or(2);
    cores.saturating_sub(1).max(1)
}

/// Separate vocals from interleaved PCM. Returns the vocals interleaved at
/// the rate and with the channel count of `samples`, and exactly as long:
/// the caller puts them in the place of what it handed in, or takes them
/// away from it sample by sample.
///
/// Reports each step as a `stems_progress` event. The model is in memory only
/// as long as this runs; loading it takes less than a second.
pub fn separate_vocals(
    app: &AppHandle,
    samples: &[f32],
    sample_rate: u32,
    channels: u16,
    block: Block,
) -> Result<Vec<f32>, String> {
    let path = model_file_path(app)?;
    if !path.exists() {
        return Err("BS-RoFormer model not installed".into());
    }
    let onnx = crate::onnx::ready(app)?;
    let run = Cancellable::new(onnx)?;
    Progress::stage("load", 0.0, "Loading ONNX model…").emit(app);
    // Nothing but the published file goes into the runtime.
    let model = super::MODEL.read_verified(&path)?;
    let threads = threads();
    let pace = Pace::load(&path).unwrap_or_else(|| Pace::supposed(threads));
    let mut separator = Separator::load(&model, block.frames, threads, pace)?;
    drop(model);

    let vocals = separator.separate(samples, sample_rate, channels, &run.0, |progress| {
        progress.emit(app);
    });
    // One that was stopped has measured it as well.
    if separator.pace.measured {
        separator.pace.save(&path);
    }
    let vocals = vocals?;
    Progress::stage("done", 100.0, "Done").emit(app);
    Ok(vocals)
}

/// The model in memory, for blocks of one length.
struct Separator {
    session: Session,
    stft: StftEngine,
    /// STFT frames in one block.
    frames: usize,
    pace: Pace,
}

impl Separator {
    /// `model` are the bytes of the published file, which the caller has
    /// checked. Not its path: see [`crate::modelfile::ModelFile::read_verified`].
    ///
    /// Without the arena and the memory pattern, tensors go back to the
    /// system as soon as they are done with. Threads that wait for work sleep
    /// instead of spinning, so that the rest of the computer stays usable.
    fn load(model: &[u8], frames: usize, threads: usize, pace: Pace) -> Result<Self, String> {
        let model = super::shorten::shorten(model, frames)?;
        let session = Session::builder()
            .map_err(|e| e.to_string())?
            .with_execution_providers([CPU::default().with_arena_allocator(false).build()])
            .map_err(|e| e.to_string())?
            .with_memory_pattern(false)
            .map_err(|e| e.to_string())?
            .with_intra_threads(threads)
            .map_err(|e| e.to_string())?
            .with_intra_op_spinning(false)
            .map_err(|e| e.to_string())?
            .commit_from_memory(&model)
            .map_err(|e| format!("Failed to load ONNX model: {e}"))?;
        Ok(Self {
            session,
            stft: StftEngine::new(),
            frames,
            pace,
        })
    }

    /// See [`separate_vocals`]. `on_progress` is called before the first
    /// block and after each one.
    fn separate(
        &mut self,
        samples: &[f32],
        sample_rate: u32,
        channels: u16,
        run: &RunOptions,
        mut on_progress: impl FnMut(Progress),
    ) -> Result<Vec<f32>, String> {
        let mix = to_stereo_441(samples, sample_rate, channels)?;
        let length = mix[0].len();
        if length == 0 {
            return Ok(Vec::new());
        }

        // The blocks overlap, and the first one starts before the audio: every
        // sample is in the same number of blocks. Around its ends the audio
        // goes on mirrored.
        let block = (self.frames - 1) * HOP_LENGTH;
        let step = block / NUM_OVERLAP;
        let border = block - step;
        let window = fade_window(block, block / 10);
        let total = (length + border).div_ceil(step);

        let mut out = [vec![0.0f32; length], vec![0.0f32; length]];
        let mut weight = vec![0.0f32; length];
        let started = Instant::now();
        let mut first = Progress::blocks(0, total, self.pace.frame_seconds * self.frames as f64);
        if !self.pace.measured {
            first.seconds_left = None;
        }
        on_progress(first);

        for done in 0..total {
            let start = (done * step) as isize - border as isize;
            let cut = |plane: &[f32]| -> Vec<f32> {
                (0..block as isize)
                    .map(|i| plane[reflect_index(start + i, length)])
                    .collect()
            };
            let vocals = self.infer_block(&cut(&mix[0]), &cut(&mix[1]), run)?;

            // The part of the block that lies inside the audio.
            let from = start.min(0).unsigned_abs();
            let at = start.max(0) as usize;
            let count = (block - from).min(length - at);
            for i in 0..count {
                let w = window[from + i];
                out[0][at + i] += vocals[0][from + i] * w;
                out[1][at + i] += vocals[1][from + i] * w;
                weight[at + i] += w;
            }
            let per_block = started.elapsed().as_secs_f64() / (done + 1) as f64;
            self.pace = Pace {
                frame_seconds: per_block / self.frames as f64,
                measured: true,
            };
            on_progress(Progress::blocks(done + 1, total, per_block));
        }

        for plane in &mut out {
            for (sample, w) in plane.iter_mut().zip(&weight) {
                *sample /= w.max(1e-8);
            }
        }
        drop((mix, weight));
        let frames = samples.len() / channels.max(1) as usize;
        from_stereo_441(out, sample_rate, channels, frames)
    }

    /// Vocals of one block, left and right.
    fn infer_block(
        &mut self,
        left: &[f32],
        right: &[f32],
        run: &RunOptions,
    ) -> Result<[Vec<f32>; 2], String> {
        let spec_l = self.stft.stft_mono(left)?;
        let spec_r = self.stft.stft_mono(right)?;
        let frames = self.frames;
        let (input, stft_repr) = pack_stereo_input(&spec_l, &spec_r, frames);
        drop((spec_l, spec_r));
        // Real and imaginary part of every frequency of both channels.
        let features = FREQ_BINS * 2 * 2;
        let tensor =
            Tensor::from_array(([1usize, frames, features], input)).map_err(|e| e.to_string())?;

        let outputs = self
            .session
            .run_with_options(ort::inputs![tensor], run)
            .map_err(|e| {
                // The runtime has no error of its own for a run that was stopped.
                if e.to_string().contains("terminate flag") {
                    return CANCELLED.to_string();
                }
                format!("ONNX inference failed: {e}")
            })?;
        let (shape, mask) = outputs[0]
            .try_extract_tensor::<f32>()
            .map_err(|e| format!("Bad ONNX output: {e}"))?;
        // [1, 1, frequencies, frames, 2]
        if mask.len() != frames * features {
            return Err(format!("Unexpected mask of the shape {shape:?}"));
        }

        let (masked_l, masked_r) = apply_mask(&stft_repr, mask, frames);
        Ok([
            self.stft.istft_mono(&masked_l, left.len())?,
            self.stft.istft_mono(&masked_r, right.len())?,
        ])
    }
}

fn fade_window(window_size: usize, fade_size: usize) -> Vec<f32> {
    let mut w = vec![1.0f32; window_size];
    if fade_size == 0 || fade_size * 2 > window_size {
        return w;
    }
    for i in 0..fade_size {
        let g = i as f32 / (fade_size as f32 - 1.0).max(1.0);
        w[i] = g;
        w[window_size - 1 - i] = g;
    }
    w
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

    if sample_rate == SAMPLE_RATE {
        return Ok(planes);
    }
    resample_planes(&planes, sample_rate, SAMPLE_RATE)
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
    if orig_sr != SAMPLE_RATE {
        planes = resample_planes(&planes, SAMPLE_RATE, orig_sr)?;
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
    use crate::audio::roformer::{BLOCKS, MODEL, MODEL_FRAMES};
    use std::path::Path;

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
        let out = from_stereo_441(planes(), SAMPLE_RATE, 4, 100).unwrap();
        assert_eq!(out.len(), 400);
        assert!(out
            .as_chunks()
            .0
            .iter()
            .all(|f| f == &[0.25, -0.25, 0.0, 0.0]));
        let mono = from_stereo_441(planes(), SAMPLE_RATE, 1, 120).unwrap();
        assert_eq!(mono.len(), 120);
    }

    #[test]
    fn a_progress_event_tells_the_rest_of_the_time() {
        let first = Progress::blocks(0, 4, 10.0);
        assert_eq!((first.percent, first.next_percent), (0.0, Some(25.0)));
        assert_eq!(first.seconds_left, Some(40.0));
        let third = Progress::blocks(3, 4, 10.0);
        assert_eq!((third.percent, third.next_percent), (75.0, Some(100.0)));
        assert_eq!(
            (third.block_seconds, third.seconds_left),
            (Some(10.0), Some(10.0))
        );
        let last = Progress::blocks(4, 4, 10.0);
        assert_eq!((last.percent, last.next_percent), (100.0, Some(100.0)));
        assert_eq!(last.seconds_left, Some(0.0));
    }

    #[test]
    fn the_pace_is_kept_for_the_next_separation() {
        let dir = tempfile::tempdir().unwrap();
        let model = dir.path().join("model.onnx");
        assert_eq!(Pace::load(&model), None);
        let pace = Pace {
            frame_seconds: 0.034,
            measured: true,
        };
        pace.save(&model);
        assert_eq!(Pace::load(&model), Some(pace));
        for broken in ["", "fast", "NaN", "inf", "-1", "0", "1e9"] {
            std::fs::write(Pace::file(&model), broken).unwrap();
            assert_eq!(Pace::load(&model), None, "{broken}");
        }
        // Nowhere to write to: no error.
        pace.save(Path::new("/nowhere/at/all/model.onnx"));
    }

    fn model() -> (Loaded, Vec<u8>) {
        let onnx = crate::onnx::load(
            &Path::new(env!("CARGO_MANIFEST_DIR")).join("onnxruntime/libonnxruntime.so"),
        )
        .unwrap();
        let path = std::env::var("SN_STEMS_MODEL").expect("SN_STEMS_MODEL: path of the model");
        (onnx, MODEL.read_verified(Path::new(&path)).unwrap())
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

    /// `SN_STEMS_MODEL=…/model.onnx cargo test --release --features stems
    /// every_block_length -- --ignored --nocapture`. Prints what
    /// [`BLOCKS`] is filled with. `SN_STEMS_FRAMES` picks one length,
    /// `SN_STEMS_VOICE` and `SN_STEMS_MUSIC` name files to measure the
    /// quality with.
    #[test]
    #[ignore = "needs the model and up to 8 GB of memory"]
    #[cfg(target_os = "linux")]
    fn every_block_length_keeps_to_its_memory() {
        let (_, model) = model();
        let only = std::env::var("SN_STEMS_FRAMES").ok();
        let file = |name: &str| {
            let path = std::env::var(name).ok()?;
            Some(crate::audio::pcm::decode_file(&path).unwrap().0)
        };
        let voice = file("SN_STEMS_VOICE");
        let music = file("SN_STEMS_MUSIC");
        for block in BLOCKS {
            if only
                .as_ref()
                .is_some_and(|f| *f != block.frames.to_string())
            {
                continue;
            }
            let mix = match (&voice, &music) {
                (Some(voice), Some(music)) => voice.iter().zip(music).map(|(v, m)| v + m).collect(),
                _ => sine((block.frames - 1) * HOP_LENGTH, SAMPLE_RATE, 2),
            };
            peak_memory();
            let started = Instant::now();
            let mut separator =
                Separator::load(&model, block.frames, threads(), Pace::supposed(1)).unwrap();
            let run = RunOptions::new().unwrap();
            let vocals = separator
                .separate(&mix, SAMPLE_RATE, 2, &run, |p| println!("{}", p.message))
                .unwrap();
            let peak = peak_memory();
            let seconds = mix.len() as f32 / 2.0 / SAMPLE_RATE as f32;
            println!(
                "{} frames: {:.2} GB, {:.1} s for each second",
                block.frames,
                peak as f64 / 1e9,
                started.elapsed().as_secs_f32() / seconds
            );
            assert_eq!(vocals.len(), mix.len());
            assert!(peak < block.memory, "{peak} bytes");
            if let Some(voice) = &voice {
                let power =
                    |samples: &mut dyn Iterator<Item = f32>| samples.map(|s| s * s).sum::<f32>();
                let noise = power(&mut voice.iter().zip(&vocals).map(|(a, b)| a - b));
                let sdr = 10.0 * (power(&mut voice.iter().copied()) / noise).log10();
                println!("vocals SDR {sdr:.2} dB");
            }
        }
    }

    #[test]
    #[ignore = "needs the model"]
    fn a_separation_can_be_stopped_in_the_middle_of_a_block() {
        let (onnx, model) = model();
        let shortest = BLOCKS[BLOCKS.len() - 1];
        assert!(shortest.frames < MODEL_FRAMES);
        let mut separator =
            Separator::load(&model, shortest.frames, threads(), Pace::supposed(1)).unwrap();
        let cancellable = Cancellable::new(onnx).unwrap();
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_millis(700));
            cancel_separation();
        });
        let started = Instant::now();
        let mix = sine(SAMPLE_RATE as usize * 10, SAMPLE_RATE, 2);
        let result = separator.separate(&mix, SAMPLE_RATE, 2, &cancellable.0, |_| {});
        assert_eq!(result.unwrap_err(), CANCELLED);
        assert!(started.elapsed().as_secs_f32() < 2.0);
    }
}
