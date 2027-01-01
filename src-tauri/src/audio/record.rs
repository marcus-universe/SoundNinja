//! Input / loopback recording via cpal.
//!
//! WASAPI loopback: call `build_input_stream` on an *output* device — cpal sets
//! `AUDCLNT_STREAMFLAGS_LOOPBACK` automatically.
//!
//! Capture callback never locks the sample buffer (live peak UI used to block it
//! after ~8s → pops/crackles). Chunks go through an mpsc channel; a collector
//! thread owns the `Vec<f32>` and keeps running waveform peaks next to it, so
//! the live waveform never folds the take or touches the sample buffer.
//!
//! The callback never waits, takes no lock and does not allocate: the chunk
//! buffers are made before the stream starts and the collector hands them
//! back. See `Capture::push`.

use cpal::traits::{DeviceTrait, StreamTrait};
use hound::{WavSpec, WavWriter};
use rodio::cpal;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{
    channel, sync_channel, Receiver, Sender, SyncSender, TryRecvError, TrySendError,
};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

use super::devices::find_device_holding_asio_lock;
use super::health::{Probe, Sign, StreamHealth};
use super::peaks::PeakAcc;
use crate::task::run_blocking;

/// Format of the take [`start_recording`] has begun, and of the WAV
/// [`stop_recording`] writes from it: the device's sample rate, and the
/// device's channel count, or 2 when the channel map is on and the source is
/// not a loopback.
#[derive(Clone, Serialize)]
pub struct RecordStartInfo {
    pub sample_rate: u32,
    pub channels: u16,
}

/// Waveform state of the take in progress, shared between the collector
/// (writer) and the live-peaks command (reader).
struct LiveTake {
    peaks: Mutex<PeakAcc>,
    sample_rate: u32,
    channels: u16,
}

/// Frames per peak window at the start of a take.
const LIVE_PEAK_WINDOW_FRAMES: usize = 16;
/// Peak windows kept for a take (1 MiB). More than file waveforms get,
/// because the record view zooms into a time range of the take.
const LIVE_PEAK_MAX_WINDOWS: usize = 1 << 18;

struct ActiveRecording {
    stop_flag: Arc<AtomicBool>,
    samples: Arc<Mutex<Vec<f32>>>,
    sample_rate: u32,
    channels: u16,
    /// Samples the collector could not take in time. See [`Capture::push`].
    dropped: Arc<AtomicU64>,
    /// How many buffers the device has delivered.
    #[cfg(feature = "speech")]
    delivered: Arc<AtomicU64>,
    /// Stream thread (owns cpal stream + chunk sender).
    _stream_join: Option<thread::JoinHandle<()>>,
    /// Appends channel chunks into `samples`.
    _collector_join: Option<thread::JoinHandle<()>>,
}

static ACTIVE: OnceLock<Mutex<Option<ActiveRecording>>> = OnceLock::new();
/// Mirrors `ACTIVE.is_some()`. `ACTIVE` stays locked for the whole of a start
/// or stop (device open, thread joins, WAV write); status polls read this
/// flag instead of queueing behind that.
static RECORDING: AtomicBool = AtomicBool::new(false);
/// Peaks of the take in progress. Its own lock for the same reason.
static LIVE: Mutex<Option<Arc<LiveTake>>> = Mutex::new(None);
static LEVEL: AtomicU32 = AtomicU32::new(0);
/// Capture gain applied while recording (0.0–2.0, default 1.0). Stored as f32 bits.
static INPUT_VOLUME: AtomicU32 = AtomicU32::new(0x3F800000);

/// Chunks that may wait for the collector. A device delivers one every few
/// milliseconds and the collector only copies them, so this fills up only
/// when the machine stalls for seconds.
const CHUNK_QUEUE: usize = 256;
/// The most chunk buffers a recording has: one for every place in the queue,
/// one in the callback's hands and one in the collector's.
const CHUNK_BUFFERS: usize = CHUNK_QUEUE + 2;
/// Buffers made before the stream starts, each with room for a tenth of a
/// second. They serve the first callbacks, before anyone knows how much the
/// device hands over at once; the collector makes the rest to measure, see
/// [`pool_plan`].
const EARLY_BUFFERS: usize = 32;
/// How much audio the buffers can hold between them while the collector is
/// held up, once their size is known.
const POOL_SECS: f64 = 3.0;
/// How often the collector looks for chunks. It asks instead of sleeping in
/// `recv`: a receiver that sleeps there has to be woken by the sender, with a
/// lock and a system call on the device's audio thread.
const COLLECT_EVERY: Duration = Duration::from_millis(5);

fn active() -> &'static Mutex<Option<ActiveRecording>> {
    ACTIVE.get_or_init(|| Mutex::new(None))
}

fn set_live(take: Option<Arc<LiveTake>>) {
    *LIVE.lock().unwrap_or_else(|e| e.into_inner()) = take;
}

fn live() -> Option<Arc<LiveTake>> {
    LIVE.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

fn current_input_volume() -> f32 {
    f32::from_bits(INPUT_VOLUME.load(Ordering::Relaxed))
}

fn write_level(peak: f32) {
    LEVEL.store(peak.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed);
}

/// How much sound the device hands over at once. A PulseAudio server that is
/// not told gives two seconds at a time: the level stands still for so long,
/// voice search hears everything late, and the end of a take is missing.
/// The other hosts have a short time of their own.
fn capture_buffer(device: &cpal::Device, sample_rate: u32) -> cpal::BufferSize {
    #[cfg(target_os = "linux")]
    if device
        .id()
        .is_ok_and(|id| id.host() == cpal::HostId::PulseAudio)
    {
        // As long as playback has it.
        return cpal::BufferSize::Fixed(sample_rate / 20);
    }
    let _ = (device, sample_rate);
    cpal::BufferSize::Default
}

/// Copies one device buffer into `chunk` the way the take stores it: as f32,
/// gain applied, clipped to full scale. With `pick` = (channels per frame,
/// left, right) only those two channels of every frame are kept; a channel
/// the device does not have falls on its last one, so a mono device gives its
/// one channel twice. Returns the peak level of what was stored.
fn fill_chunk<T: Copy>(
    chunk: &mut Vec<f32>,
    data: &[T],
    to_f32: fn(T) -> f32,
    gain: f32,
    pick: Option<(usize, usize, usize)>,
) -> f32 {
    chunk.clear();
    let mut peak = 0.0f32;
    let mut put = |sample: T| {
        let value = (to_f32(sample) * gain).clamp(-1.0, 1.0);
        peak = peak.max(value.abs());
        chunk.push(value);
    };
    match pick {
        Some((channels, left, right)) => {
            let channels = channels.max(1);
            let (left, right) = (left.min(channels - 1), right.min(channels - 1));
            for frame in data.chunks_exact(channels) {
                put(frame[left]);
                put(frame[right]);
            }
        }
        None => data.iter().copied().for_each(&mut put),
    }
    peak
}

/// The device callback's side of a recording.
struct Capture {
    /// To the collector.
    chunks: SyncSender<Vec<f32>>,
    /// Buffers the collector is done with, to be filled again.
    spare: Receiver<Vec<f32>>,
    /// A buffer that found the queue full, kept for the next callback.
    held: Option<Vec<f32>>,
    /// Channels per frame of the device, when only the picked pair of them is
    /// stored (ASIO channel map).
    extract_from: Option<usize>,
    stop: Arc<AtomicBool>,
    dropped: Arc<AtomicU64>,
    /// Buffers the device has handed over so far. Only moves while the stream
    /// is alive, which is what [`watch_capture`] reads it for.
    delivered: Arc<AtomicU64>,
}

impl Capture {
    /// Takes one buffer from the device: gain, level meter, off to the
    /// collector. Never touches the sample `Mutex`.
    ///
    /// This runs on the device's audio thread and must not wait there. A
    /// callback that blocks makes the driver lose audio, and an ASIO driver
    /// stalls its playback side with it. So the buffers come back from the
    /// collector instead of being allocated here, and when the collector
    /// cannot keep up the chunk is counted as dropped, not waited for.
    ///
    /// A buffer only allocates when the device hands over more at once than
    /// it was made for. The collector sees to it that this stays the
    /// exception: it makes and resizes the buffers to what the device really
    /// delivers, on its own thread.
    fn push<T: Copy>(&mut self, data: &[T], to_f32: fn(T) -> f32) {
        self.delivered.fetch_add(1, Ordering::Relaxed);
        if self.stop.load(Ordering::Relaxed) {
            return;
        }
        let pick = self.extract_from.map(|channels| {
            let (left, right) = super::channel_map::input_picks();
            (channels, left, right)
        });
        let Some(mut chunk) = self.held.take().or_else(|| self.spare.try_recv().ok()) else {
            // Every buffer is with the collector. Making one here would be
            // an allocation on the audio thread, at the very moment the
            // machine is not keeping up.
            let stored = match pick {
                Some((channels, _, _)) => data.len() / channels.max(1) * 2,
                None => data.len(),
            };
            self.dropped.fetch_add(stored as u64, Ordering::Relaxed);
            return;
        };
        let peak = fill_chunk(&mut chunk, data, to_f32, current_input_volume(), pick);
        write_level(peak);
        match self.chunks.try_send(chunk) {
            Ok(()) => {}
            Err(TrySendError::Full(chunk)) => {
                self.dropped
                    .fetch_add(chunk.len() as u64, Ordering::Relaxed);
                self.held = Some(chunk);
            }
            // The recording is ending.
            Err(TrySendError::Disconnected(_)) => {}
        }
    }
}

/// Set the capture gain, 0–2 (clamped; 1 leaves the signal as it is). The
/// gain is applied before the samples are stored, so it is in the recording,
/// and a take in progress follows from its next buffer on.
#[tauri::command(async)]
pub fn set_input_volume(volume: f32) {
    // Allow up to +6 dB (~2.0) for quiet mics.
    INPUT_VOLUME.store(volume.clamp(0.0, 2.0).to_bits(), Ordering::Relaxed);
}

/// The capture gain in use, 0–2. See [`set_input_volume`].
#[tauri::command(async)]
pub fn get_input_volume() -> f32 {
    current_input_volume()
}

/// Opens the capture stream for a device that delivers samples of type `T`.
fn build_stream<T>(
    device: &cpal::Device,
    config: cpal::StreamConfig,
    mut capture: Capture,
    health: Arc<StreamHealth>,
    to_f32: fn(T) -> f32,
) -> Result<cpal::Stream, String>
where
    T: cpal::SizedSample + Copy + 'static,
{
    device
        .build_input_stream(
            config,
            move |data: &[T], _: &cpal::InputCallbackInfo| capture.push(data, to_f32),
            move |err| health.report(&err),
            None,
        )
        .map_err(|e| e.to_string())
}

/// Opens the capture stream in whatever sample format the device delivers.
fn build_stream_for(
    format: cpal::SampleFormat,
    device: &cpal::Device,
    config: cpal::StreamConfig,
    capture: Capture,
    health: Arc<StreamHealth>,
) -> Result<cpal::Stream, String> {
    use cpal::SampleFormat as Format;
    match format {
        Format::F32 => build_stream::<f32>(device, config, capture, health, |s| s),
        Format::F64 => build_stream::<f64>(device, config, capture, health, |s| s as f32),
        Format::I16 => build_stream::<i16>(device, config, capture, health, |s| {
            s as f32 / i16::MAX as f32
        }),
        // Raw ALSA devices often deliver nothing else.
        Format::I32 => build_stream::<i32>(device, config, capture, health, |s| {
            s as f32 / i32::MAX as f32
        }),
        Format::U16 => build_stream::<u16>(device, config, capture, health, |s| {
            (s as f32 - 32_768.0) / 32_768.0
        }),
        // 24 bit is what many ASIO drivers and USB interfaces deliver.
        Format::I24 => build_stream::<cpal::I24>(device, config, capture, health, to_f32),
        Format::U24 => build_stream::<cpal::U24>(device, config, capture, health, to_f32),
        Format::I8 => build_stream::<i8>(device, config, capture, health, to_f32),
        Format::U8 => build_stream::<u8>(device, config, capture, health, to_f32),
        Format::U32 => build_stream::<u32>(device, config, capture, health, to_f32),
        Format::I64 => build_stream::<i64>(device, config, capture, health, to_f32),
        Format::U64 => build_stream::<u64>(device, config, capture, health, to_f32),
        other => Err(format!("Unsupported sample format: {other:?}")),
    }
}

/// A sample of any format cpal knows, as f32 in -1..1.
fn to_f32<T>(sample: T) -> f32
where
    f32: cpal::FromSample<T>,
{
    <f32 as cpal::FromSample<T>>::from_sample_(sample)
}

/// Follows up on an error that may have ended the capture stream (see
/// [`super::health`]): a device that still hands over buffers is alive, one
/// that has not for a while is declared lost. `delivered` is the count of
/// buffers so far.
///
/// Loopback capture gets no buffers while the machine plays nothing, so for
/// it silence proves nothing and the stream is never given up this way.
fn watch_capture(
    watch: &mut Option<(Probe, u64)>,
    health: &StreamHealth,
    delivered: u64,
    loopback: bool,
    now: Instant,
) {
    let fresh_doubt = health.take_doubt();
    let Some((probe, seen)) = watch.as_mut() else {
        if fresh_doubt {
            *watch = Some((Probe::start(now), delivered));
        }
        return;
    };
    let sign = if delivered != *seen {
        Sign::Moved
    } else if loopback {
        Sign::Unknown
    } else {
        Sign::Still
    };
    *seen = delivered;
    match probe.look(now, sign, fresh_doubt) {
        Some(true) => *watch = None,
        Some(false) => {
            *watch = None;
            health.declare_lost();
        }
        None => {}
    }
}

/// How many chunk buffers to make beyond the early ones, and with how much
/// room each, once the first chunk shows that the device hands over `chunk`
/// samples at a time (`per_sec` samples make a second).
///
/// Enough for [`POOL_SECS`] of audio, within what the queue can hold. Sized
/// by time and not by count: a device that delivers a tenth of a second at
/// once would otherwise get 25 seconds' worth of buffers.
///
/// The first chunk is not always the measure of the ones that follow: it can
/// be a short one, and a sound server may raise its buffer size while the
/// take runs. Buffers made to fit it exactly would then each have to grow on
/// the audio thread, once. So none is made smaller than [`LEAST_ROOM_PART`]
/// and [`LEAST_ROOM_CAP`] allow.
///
/// That makes growing there rare, not impossible: a device that moves to
/// chunks beyond this room still makes each buffer waiting in the pool grow
/// once, before the collector has seen the new size and resized them.
fn pool_plan(chunk: usize, per_sec: usize) -> (usize, usize) {
    let chunk = chunk.max(1);
    let wanted = (POOL_SECS * per_sec as f64 / chunk as f64).ceil() as usize;
    let more = wanted.clamp(EARLY_BUFFERS, CHUNK_BUFFERS) - EARLY_BUFFERS;
    let least = (per_sec / LEAST_ROOM_PART).min(LEAST_ROOM_CAP);
    (more, roomy(chunk).max(least))
}

/// The least room a pooled buffer gets is this part of a second, 50 ms...
const LEAST_ROOM_PART: usize = 20;

/// ...or this many samples where 50 ms would be more (above stereo at
/// 82 kHz), so that many channels at a high rate do not turn the pool into
/// tens of megabytes kept for nothing.
const LEAST_ROOM_CAP: usize = 8_192;

/// Room for a chunk with a quarter to spare: devices do not hand over the
/// same amount every time.
fn roomy(chunk: usize) -> usize {
    chunk + chunk / 4
}

fn spawn_collector(
    rx: Receiver<Vec<f32>>,
    spare: SyncSender<Vec<f32>>,
    samples: Arc<Mutex<Vec<f32>>>,
    live: Arc<LiveTake>,
    pre_reserve: usize,
) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        if let Ok(mut g) = samples.lock() {
            g.reserve(pre_reserve);
        }
        // The largest chunk the device has handed over so far.
        let mut largest = 0usize;
        loop {
            let chunk = match rx.try_recv() {
                Ok(chunk) => chunk,
                // See `COLLECT_EVERY` for why this does not wait in `recv`.
                Err(TryRecvError::Empty) => {
                    thread::sleep(COLLECT_EVERY);
                    continue;
                }
                // The stream is closed and everything it sent is taken.
                Err(TryRecvError::Disconnected) => break,
            };
            if let Ok(mut g) = samples.lock() {
                g.extend_from_slice(&chunk);
            }
            if let Ok(mut peaks) = live.peaks.lock() {
                peaks.push(&chunk, live.channels);
            }
            if largest == 0 {
                // Now it is known what the device delivers: the rest of the
                // buffers, made to measure and off the audio thread.
                let per_sec = live.sample_rate as usize * live.channels as usize;
                let (more, room) = pool_plan(chunk.len(), per_sec);
                for _ in 0..more {
                    let _ = spare.try_send(Vec::with_capacity(room));
                }
            }
            largest = largest.max(chunk.len());
            let mut chunk = chunk;
            if chunk.capacity() < largest {
                // Grown here, so that the callback does not have to.
                chunk.clear();
                chunk.reserve(roomy(largest));
            }
            // Back to the callback to be filled again. Without this the
            // callback runs out of buffers and the take out of samples.
            let _ = spare.try_send(chunk);
        }
    })
}

fn temp_record_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("recordings");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Opening a capture device can take a noticeable moment (ASIO driver load,
/// PipeWire connect), so it runs on the blocking pool, not the main thread.
#[tauri::command]
pub async fn start_recording(
    app: AppHandle,
    device_name: String,
    host_name: Option<String>,
    loopback: bool,
) -> Result<RecordStartInfo, String> {
    run_blocking(move || start_recording_blocking(app, device_name, host_name, loopback)).await
}

pub(crate) fn start_recording_blocking(
    app: AppHandle,
    device_name: String,
    host_name: Option<String>,
    loopback: bool,
) -> Result<RecordStartInfo, String> {
    let mut guard = active().lock().map_err(|e| e.to_string())?;
    if guard.is_some() {
        return Err("Already recording".into());
    }

    // Strip "(PC Audio)" suffix if the UI sent the decorated name.
    let clean_name = device_name
        .strip_suffix(" (PC Audio)")
        .unwrap_or(&device_name)
        .to_string();

    // Finding an ASIO device, asking it for its format and opening its stream
    // all go into the driver, and only one thread may be in there at a time.
    // The stream is built on its own thread below while this one keeps the
    // lock, and gives it back once the stream exists, so the capture
    // callback never runs behind it.
    let asio_guard =
        super::devices::is_asio_host_name(host_name.as_deref()).then(super::devices::lock_asio_api);
    let device = find_device_holding_asio_lock(&clean_name, host_name.as_deref(), loopback)
        .map_err(|e| e.to_string())?;

    let supported = if loopback {
        device
            .default_output_config()
            .map_err(|e| format!("No output config for loopback: {e}"))?
    } else {
        device
            .default_input_config()
            .map_err(|e| format!("No input config: {e}"))?
    };

    let sample_format = supported.sample_format();
    let mut config: cpal::StreamConfig = supported.into();
    config.buffer_size = capture_buffer(&device, config.sample_rate);
    let sample_rate: u32 = config.sample_rate;
    let hw_channels: u16 = config.channels;
    let extract = super::channel_map::input_enabled() && !loopback;
    let channels: u16 = if extract { 2 } else { hw_channels };

    let samples = Arc::new(Mutex::new(Vec::<f32>::new()));
    let stop_flag = Arc::new(AtomicBool::new(false));
    let dropped = Arc::new(AtomicU64::new(0));
    let delivered = Arc::new(AtomicU64::new(0));
    #[cfg(feature = "speech")]
    let delivered_so_far = Arc::clone(&delivered);
    let health = Arc::new(StreamHealth::default());
    write_level(0.0);

    let (chunk_tx, chunk_rx) = sync_channel::<Vec<f32>>(CHUNK_QUEUE);
    let (spare_tx, spare_rx) = sync_channel::<Vec<f32>>(CHUNK_BUFFERS);
    // Room for a tenth of a second each, more than a device hands over at
    // once. The collector makes the others when the first chunk has come.
    let chunk_capacity = sample_rate as usize * hw_channels as usize / 10;
    for _ in 0..EARLY_BUFFERS {
        let _ = spare_tx.try_send(Vec::with_capacity(chunk_capacity));
    }
    let capture = Capture {
        chunks: chunk_tx,
        spare: spare_rx,
        held: None,
        extract_from: extract.then_some(hw_channels as usize),
        stop: stop_flag.clone(),
        dropped: Arc::clone(&dropped),
        delivered: Arc::clone(&delivered),
    };
    let pre_reserve = (sample_rate as usize)
        .saturating_mul(channels as usize)
        .saturating_mul(120); // ~2 min headroom
    let live_take = Arc::new(LiveTake {
        peaks: Mutex::new(PeakAcc::with_limits(
            LIVE_PEAK_WINDOW_FRAMES,
            LIVE_PEAK_MAX_WINDOWS,
        )),
        sample_rate,
        channels,
    });
    let collector_join = spawn_collector(
        chunk_rx,
        spare_tx,
        samples.clone(),
        Arc::clone(&live_take),
        pre_reserve,
    );

    let stop_c = stop_flag.clone();
    let app_stream = app.clone();
    let (ready_tx, ready_rx): (Sender<Result<(), String>>, _) = channel();

    let stream_join = thread::spawn(move || {
        let stream = build_stream_for(sample_format, &device, config, capture, Arc::clone(&health));

        match stream {
            Ok(s) => {
                if let Err(e) = s.play() {
                    let _ = ready_tx.send(Err(e.to_string()));
                    return;
                }
                let _ = ready_tx.send(Ok(()));
                // Keep stream alive until stop (dropping sender closes collector).
                let mut told = false;
                let mut watch = None;
                while !stop_c.load(Ordering::Relaxed) {
                    // Unplugged or switched off: nothing more will arrive. The
                    // frontend ends the recording and keeps what there is.
                    if !told {
                        let delivered = delivered.load(Ordering::Relaxed);
                        watch_capture(&mut watch, &health, delivered, loopback, Instant::now());
                        if let Some(reason) = health.lost() {
                            told = true;
                            eprintln!("Recording device is gone: {reason}");
                            let _ = app_stream.emit("record_device_lost", reason);
                        }
                    }
                    thread::sleep(std::time::Duration::from_millis(50));
                }
                drop(s);
            }
            Err(e) => {
                let _ = ready_tx.send(Err(e));
            }
        }
    });

    ready_rx.recv().map_err(|e| e.to_string())??;
    drop(asio_guard);

    // Level meter ticker
    let app_level = app;
    let stop_level = stop_flag.clone();
    thread::spawn(move || {
        while !stop_level.load(Ordering::Relaxed) {
            let bits = LEVEL.load(Ordering::Relaxed);
            let level = f32::from_bits(bits);
            let _ = app_level.emit("record_level", level);
            thread::sleep(std::time::Duration::from_millis(50));
        }
    });

    *guard = Some(ActiveRecording {
        stop_flag,
        samples,
        sample_rate,
        channels,
        dropped,
        #[cfg(feature = "speech")]
        delivered: delivered_so_far,
        _stream_join: Some(stream_join),
        _collector_join: Some(collector_join),
    });
    set_live(Some(live_take));
    RECORDING.store(true, Ordering::Release);

    Ok(RecordStartInfo {
        sample_rate,
        channels,
    })
}

/// Joins the capture threads and writes the take to a WAV — seconds for a
/// long recording, so it runs on the blocking pool, not the main thread.
#[tauri::command]
pub async fn stop_recording(app: AppHandle) -> Result<String, String> {
    run_blocking(move || stop_recording_blocking(app)).await
}

/// A finished take: interleaved samples, never empty.
pub(crate) struct Take {
    pub samples: Vec<f32>,
    pub sample_rate: u32,
    pub channels: u16,
}

/// Peak of the buffer the device delivered last, and None before the first.
/// Zero is silence then: a microphone with a noise gate has no other.
#[cfg(feature = "speech")]
pub(crate) fn level_once_delivered() -> Option<f32> {
    let guard = active().lock().ok()?;
    let delivered = guard.as_ref()?.delivered.load(Ordering::Relaxed);
    (delivered > 0).then(get_record_level)
}

/// What was captured so far. The recording goes on. None when there is
/// nothing yet.
#[cfg(feature = "speech")]
pub(crate) fn peek_take() -> Option<Take> {
    let guard = active().lock().ok()?;
    let rec = guard.as_ref()?;
    let samples = rec.samples.lock().ok()?.clone();
    (!samples.is_empty()).then_some(Take {
        samples,
        sample_rate: rec.sample_rate,
        channels: rec.channels,
    })
}

/// Ends the recording and hands over what was captured.
pub(crate) fn finish_take(app: &AppHandle) -> Result<Take, String> {
    let mut guard = active().lock().map_err(|e| e.to_string())?;
    let rec = guard.take().ok_or("Not recording")?;
    RECORDING.store(false, Ordering::Release);
    set_live(None);
    rec.stop_flag.store(true, Ordering::Relaxed);
    // Stream drop closes chunk sender → collector drains + exits.
    if let Some(j) = rec._stream_join {
        let _ = j.join();
    }
    if let Some(j) = rec._collector_join {
        let _ = j.join();
    }
    write_level(0.0);
    let _ = app.emit("record_level", 0.0f32);

    // The take has gaps: say how much is missing instead of handing over a
    // recording that only sounds wrong.
    let dropped = rec.dropped.load(Ordering::Relaxed);
    if dropped > 0 {
        let missing = dropped_secs(dropped, rec.sample_rate, rec.channels);
        eprintln!("Recording lost {missing:.2}s of audio: the machine could not keep up");
        let _ = app.emit("record_dropped", missing);
    }

    // Both threads are joined, so nothing else uses the buffer: take it
    // instead of copying a take that can be hundreds of megabytes.
    let samples = std::mem::take(&mut *rec.samples.lock().map_err(|e| e.to_string())?);
    if samples.is_empty() {
        return Err("No audio captured".into());
    }
    Ok(Take {
        samples,
        sample_rate: rec.sample_rate,
        channels: rec.channels,
    })
}

fn stop_recording_blocking(app: AppHandle) -> Result<String, String> {
    let take = finish_take(&app)?;
    let dir = temp_record_dir(&app)?;
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let path = dir.join(format!("recording_{ts}.wav"));

    let spec = WavSpec {
        channels: take.channels,
        sample_rate: take.sample_rate,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = WavWriter::create(&path, spec).map_err(|e| e.to_string())?;
    for s in take.samples {
        let clamped = s.clamp(-1.0, 1.0);
        let i = (clamped * i16::MAX as f32) as i16;
        writer.write_sample(i).map_err(|e| e.to_string())?;
    }
    writer.finalize().map_err(|e| e.to_string())?;

    Ok(path.to_string_lossy().to_string())
}

/// Tear down capture without writing a file. Used on shutdown, where the
/// recorded audio is discarded anyway.
pub fn abort_recording() {
    let Ok(mut guard) = active().lock() else {
        return;
    };
    let Some(rec) = guard.take() else { return };
    RECORDING.store(false, Ordering::Release);
    set_live(None);
    rec.stop_flag.store(true, Ordering::Relaxed);
    if let Some(j) = rec._stream_join {
        let _ = j.join();
    }
    if let Some(j) = rec._collector_join {
        let _ = j.join();
    }
    write_level(0.0);
}

/// Length of audio that `samples` dropped samples of a take stand for.
fn dropped_secs(samples: u64, sample_rate: u32, channels: u16) -> f64 {
    let per_sec = sample_rate as f64 * channels.max(1) as f64;
    if per_sec > 0.0 {
        samples as f64 / per_sec
    } else {
        0.0
    }
}

/// Live min/max peaks while recording: `[min0, max0, min1, max1, …]` plus duration.
/// Served from the collector's running peaks, so the cost does not grow with
/// the length of the take and the sample buffer is never locked.
#[tauri::command(async)]
pub fn get_live_record_peaks(
    buckets: usize,
    start_sec: Option<f64>,
    end_sec: Option<f64>,
) -> Result<(f64, Vec<f32>), String> {
    let buckets = buckets.max(1);
    let Some(take) = live() else {
        return Ok((0.0, vec![0.0; buckets * 2]));
    };
    let peaks = take.peaks.lock().map_err(|e| e.to_string())?;
    Ok(live_peaks(
        &peaks,
        take.sample_rate,
        buckets,
        start_sec,
        end_sec,
    ))
}

/// `(duration, peaks)` of the optional time range of a take.
fn live_peaks(
    peaks: &PeakAcc,
    sample_rate: u32,
    buckets: usize,
    start_sec: Option<f64>,
    end_sec: Option<f64>,
) -> (f64, Vec<f32>) {
    let frames = peaks.frames();
    if frames == 0 || sample_rate == 0 {
        return (0.0, vec![0.0; buckets * 2]);
    }
    let rate = sample_rate as f64;
    let duration = frames as f64 / rate;
    let start_s = start_sec.unwrap_or(0.0).clamp(0.0, duration);
    let end_s = end_sec.unwrap_or(duration).clamp(start_s, duration);
    let start_frame = ((start_s * rate).round() as usize).min(frames);
    let end_frame = ((end_s * rate).round() as usize).min(frames);
    (
        duration,
        peaks.range_to_buckets(buckets, start_frame, end_frame),
    )
}

/// Peak of the buffer the device delivered last, 0–1, after the capture
/// gain. `0` when nothing is being recorded. While a recording runs the same
/// value goes out as the `record_level` event about every 50 ms.
#[tauri::command]
pub fn get_record_level() -> f32 {
    f32::from_bits(LEVEL.load(Ordering::Relaxed))
}

/// Whether a take is in progress. Reads a flag and never waits, even while a
/// start or stop holds the recorder's lock. The flag turns true once the
/// device stream runs and false as soon as a stop begins.
#[tauri::command]
pub fn is_recording() -> bool {
    RECORDING.load(Ordering::Acquire)
}

#[cfg(test)]
mod tests {
    use super::{
        capture_buffer, dropped_secs, fill_chunk, live_peaks, pool_plan, spawn_collector, to_f32,
        watch_capture, Capture, LiveTake, PeakAcc, CHUNK_BUFFERS, CHUNK_QUEUE, EARLY_BUFFERS,
        LEAST_ROOM_CAP, LIVE_PEAK_MAX_WINDOWS, LIVE_PEAK_WINDOW_FRAMES,
    };
    use crate::audio::health::StreamHealth;
    use rodio::cpal::{self, ErrorKind};
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::mpsc::{sync_channel, Receiver, SyncSender};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    fn same(sample: f32) -> f32 {
        sample
    }

    #[test]
    fn a_chunk_holds_the_buffer_with_gain_clipped_to_full_scale() {
        let mut chunk = vec![9.0; 3];
        let peak = fill_chunk(&mut chunk, &[0.25f32, -0.5, 0.75], same, 2.0, None);
        assert_eq!(chunk, vec![0.5, -1.0, 1.0]);
        assert_eq!(peak, 1.0);
    }

    /// Needs a microphone, or the monitor of a null sink:
    /// `cargo test -- --ignored --nocapture sound_arrives`.
    #[test]
    #[ignore = "needs a recording device"]
    fn sound_arrives_in_short_steps_and_complete() {
        use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
        let device = cpal::default_host().default_input_device().unwrap();
        let supported = device.default_input_config().unwrap();
        let format = supported.sample_format();
        let mut config: cpal::StreamConfig = supported.into();
        config.buffer_size = capture_buffer(&device, config.sample_rate);
        let (tx, rx) = std::sync::mpsc::channel();
        let stream = device
            .build_input_stream_raw(
                config,
                format,
                move |data: &cpal::Data, _: &_| {
                    let _ = tx.send((Instant::now(), data.len()));
                },
                |e| eprintln!("{e}"),
                None,
            )
            .unwrap();
        stream.play().unwrap();
        std::thread::sleep(Duration::from_secs(4));
        drop(stream);
        let steps: Vec<(Instant, usize)> = rx.iter().collect();
        let (first, last) = (steps[0].0, steps[steps.len() - 1].0);
        let longest = steps.windows(2).map(|w| w[1].0 - w[0].0).max().unwrap();
        let frames: usize =
            steps[1..].iter().map(|s| s.1).sum::<usize>() / config.channels as usize;
        let sound = frames as f64 / config.sample_rate as f64;
        let time = (last - first).as_secs_f64();
        println!(
            "{} steps, longest {longest:?}, {sound:.3} s of sound in {time:.3} s",
            steps.len()
        );
        assert!(longest < Duration::from_millis(250));
        assert!((sound - time).abs() < 0.15);
    }

    #[test]
    fn a_chunk_converts_integer_samples() {
        let mut chunk = Vec::new();
        let to_f32: fn(i16) -> f32 = |s| s as f32 / i16::MAX as f32;
        let peak = fill_chunk(&mut chunk, &[i16::MAX, 0, -i16::MAX], to_f32, 1.0, None);
        assert_eq!(chunk, vec![1.0, 0.0, -1.0]);
        assert_eq!(peak, 1.0);
    }

    #[test]
    fn a_chunk_keeps_only_the_picked_pair_of_channels() {
        // Two frames of four channels; the first and third are picked.
        let data = [0.1f32, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8];
        let mut chunk = Vec::new();
        let peak = fill_chunk(&mut chunk, &data, same, 1.0, Some((4, 0, 2)));
        assert_eq!(chunk, vec![0.1, 0.3, 0.5, 0.7]);
        assert_eq!(peak, 0.7);

        // Stereo as it comes.
        fill_chunk(
            &mut chunk,
            &[0.1f32, 0.2, 0.3, 0.4],
            same,
            1.0,
            Some((2, 0, 1)),
        );
        assert_eq!(chunk, vec![0.1, 0.2, 0.3, 0.4]);
    }

    #[test]
    fn a_pick_the_device_does_not_have_falls_on_its_last_channel() {
        let mut chunk = Vec::new();
        // A mono device gives its one channel twice.
        fill_chunk(&mut chunk, &[0.2f32, -0.4], same, 1.0, Some((1, 0, 1)));
        assert_eq!(chunk, vec![0.2, 0.2, -0.4, -0.4]);
        // Channels 7 and 8 picked on a stereo device.
        fill_chunk(&mut chunk, &[0.1f32, 0.9], same, 1.0, Some((2, 6, 7)));
        assert_eq!(chunk, vec![0.9, 0.9]);
        // A buffer that ends inside a frame: the rest is left out, not read
        // past its end.
        fill_chunk(&mut chunk, &[0.1f32, 0.2, 0.3], same, 1.0, Some((2, 0, 1)));
        assert_eq!(chunk, vec![0.1, 0.2]);
    }

    struct Rig {
        capture: Capture,
        chunks: Receiver<Vec<f32>>,
        spare: SyncSender<Vec<f32>>,
        stop: Arc<AtomicBool>,
        dropped: Arc<AtomicU64>,
        delivered: Arc<AtomicU64>,
    }

    /// A capture with room for `queue` chunks on the way to the collector and
    /// `buffers` chunk buffers to fill.
    fn rig(queue: usize, buffers: usize) -> Rig {
        let (chunk_tx, chunks) = sync_channel(queue);
        let (spare, spare_rx) = sync_channel(buffers.max(1));
        for _ in 0..buffers {
            spare.send(Vec::with_capacity(64)).unwrap();
        }
        let stop = Arc::new(AtomicBool::new(false));
        let dropped = Arc::new(AtomicU64::new(0));
        let delivered = Arc::new(AtomicU64::new(0));
        let capture = Capture {
            chunks: chunk_tx,
            spare: spare_rx,
            held: None,
            extract_from: None,
            stop: Arc::clone(&stop),
            dropped: Arc::clone(&dropped),
            delivered: Arc::clone(&delivered),
        };
        Rig {
            capture,
            chunks,
            spare,
            stop,
            dropped,
            delivered,
        }
    }

    #[test]
    fn capture_fills_the_buffers_the_collector_gives_back() {
        let mut rig = rig(4, 0);
        let buffer = Vec::with_capacity(64);
        let allocation = buffer.as_ptr();
        rig.spare.send(buffer).unwrap();

        rig.capture.push(&[0.5f32, -0.5], same);
        let chunk = rig.chunks.try_recv().unwrap();
        assert_eq!(chunk, vec![0.5, -0.5]);
        assert_eq!(chunk.as_ptr(), allocation, "a new buffer was allocated");
        assert_eq!(rig.delivered.load(Ordering::Relaxed), 1);
    }

    /// With no buffer left, making one would be an allocation on the audio
    /// thread. The chunk is counted as dropped instead.
    #[test]
    fn capture_drops_instead_of_allocating_when_no_buffer_is_left() {
        let mut rig = rig(4, 0);
        rig.capture.push(&[0.5f32, -0.5, 0.25], same);
        assert!(rig.chunks.try_recv().is_err());
        assert_eq!(rig.dropped.load(Ordering::Relaxed), 3);

        // Only the picked pair of every frame would have been stored.
        rig.capture.extract_from = Some(4);
        rig.capture.push(&[0.1f32; 8], same);
        assert_eq!(rig.dropped.load(Ordering::Relaxed), 3 + 4);
        // The device did hand over buffers: the stream is alive.
        assert_eq!(rig.delivered.load(Ordering::Relaxed), 2);
    }

    /// The real collector behind the real callback side, with far more chunks
    /// than there are buffers: every chunk has to come back to be filled
    /// again, and none may be lost, doubled or out of order.
    #[test]
    fn a_long_take_goes_round_through_the_collector_without_loss() {
        let (chunk_tx, chunk_rx) = sync_channel(CHUNK_QUEUE);
        let (spare_tx, spare_rx) = sync_channel(CHUNK_BUFFERS);
        for _ in 0..EARLY_BUFFERS {
            spare_tx.send(Vec::with_capacity(8)).unwrap();
        }
        let samples = Arc::new(Mutex::new(Vec::new()));
        let live = Arc::new(LiveTake {
            peaks: Mutex::new(PeakAcc::with_limits(
                LIVE_PEAK_WINDOW_FRAMES,
                LIVE_PEAK_MAX_WINDOWS,
            )),
            sample_rate: 48_000,
            channels: 1,
        });
        let collector = spawn_collector(chunk_rx, spare_tx, Arc::clone(&samples), live, 0);
        let dropped = Arc::new(AtomicU64::new(0));
        let mut capture = Capture {
            chunks: chunk_tx,
            spare: spare_rx,
            held: None,
            extract_from: None,
            stop: Arc::new(AtomicBool::new(false)),
            dropped: Arc::clone(&dropped),
            delivered: Arc::new(AtomicU64::new(0)),
        };

        let chunks = CHUNK_BUFFERS * 4;
        let deadline = Instant::now() + Duration::from_secs(20);
        for i in 0..chunks {
            // A device paces its buffers; this loop does not, so it waits
            // for the collector where a device would simply come later.
            let before = dropped.load(Ordering::Relaxed);
            loop {
                capture.push(&[i as f32 / chunks as f32; 2], same);
                if dropped.load(Ordering::Relaxed) == before {
                    break;
                }
                assert!(
                    Instant::now() < deadline,
                    "the collector gave no buffer back"
                );
                dropped.store(before, Ordering::Relaxed);
                std::thread::sleep(Duration::from_millis(1));
            }
        }
        // Closing the stream ends the collector once it has taken everything.
        drop(capture);
        collector.join().unwrap();

        let taken = samples.lock().unwrap();
        assert_eq!(taken.len(), chunks * 2);
        for (i, pair) in taken.as_chunks::<2>().0.iter().enumerate() {
            assert_eq!(pair, &[i as f32 / chunks as f32; 2], "chunk {i}");
        }
    }

    #[test]
    fn the_buffer_pool_is_sized_by_time_not_by_count() {
        let stereo_48k = 96_000;
        // 10 ms at a time: three seconds would be 300 buffers, the queue
        // holds fewer. All of them, each with room for 50 ms: the chunks may
        // get longer than the first one was.
        assert_eq!(
            pool_plan(960, stereo_48k),
            (CHUNK_BUFFERS - EARLY_BUFFERS, 4_800)
        );
        // Eight channels at 192 kHz: 50 ms would be 76 800 samples a buffer.
        assert_eq!(pool_plan(1_536, 1_536_000).1, LEAST_ROOM_CAP);
        assert_eq!(pool_plan(15_360, 1_536_000).1, 19_200);
        // A tenth of a second at a time: 30 buffers are three seconds, and
        // the early ones are among them.
        assert_eq!(pool_plan(9_600, stereo_48k), (0, 12_000));
        // 50 ms at a time: 60 buffers.
        assert_eq!(pool_plan(4_800, stereo_48k), (60 - EARLY_BUFFERS, 6_000));
        // Nonsense in, no panic out.
        assert_eq!(pool_plan(0, 0).0, 0);
    }

    /// The collector learns from the first chunk how much the device hands
    /// over at once and makes the buffers for that, so that the callback
    /// does not have to grow them on the audio thread.
    #[test]
    fn the_collector_makes_the_buffers_to_the_size_the_device_delivers() {
        let (chunk_tx, chunk_rx) = sync_channel(CHUNK_QUEUE);
        let (spare_tx, spare_rx) = sync_channel(CHUNK_BUFFERS);
        let samples = Arc::new(Mutex::new(Vec::new()));
        let live = Arc::new(LiveTake {
            peaks: Mutex::new(PeakAcc::with_limits(
                LIVE_PEAK_WINDOW_FRAMES,
                LIVE_PEAK_MAX_WINDOWS,
            )),
            sample_rate: 48_000,
            channels: 2,
        });
        let collector = spawn_collector(chunk_rx, spare_tx, samples, live, 0);

        // An early buffer that was too small for what the device delivered.
        let mut first = Vec::with_capacity(8);
        first.extend_from_slice(&[0.25f32; 960]);
        chunk_tx.send(first).unwrap();
        drop(chunk_tx);
        collector.join().unwrap();

        let buffers: Vec<Vec<f32>> = spare_rx.try_iter().collect();
        // The ones made to measure, and the one that came through.
        assert_eq!(buffers.len(), CHUNK_BUFFERS - EARLY_BUFFERS + 1);
        assert!(
            buffers.iter().all(|buffer| buffer.capacity() >= 960),
            "a buffer is too small"
        );
    }

    #[test]
    fn samples_of_any_width_come_out_between_minus_one_and_one() {
        assert_eq!(to_f32(0i8), 0.0);
        assert_eq!(to_f32(i8::MIN), -1.0);
        assert_eq!(to_f32(128u8), 0.0);
        assert_eq!(to_f32(u32::MAX / 2 + 1), 0.0);
        assert_eq!(to_f32(i64::MIN), -1.0);
        // 24 bit, as ASIO drivers and USB interfaces deliver it.
        let full = cpal::I24::new(8_388_607).unwrap();
        let half = cpal::I24::new(4_194_304).unwrap();
        let low = cpal::I24::new(-8_388_608).unwrap();
        assert!((to_f32(full) - 1.0).abs() < 1e-6);
        assert!((to_f32(half) - 0.5).abs() < 1e-6);
        assert_eq!(to_f32(low), -1.0);
    }

    /// An error that may or may not have ended the stream: a microphone that
    /// keeps delivering is alive, one that stopped is gone.
    #[test]
    fn a_capture_stream_in_doubt_is_judged_by_whether_buffers_still_come() {
        let start = Instant::now();
        let later = |ms: u64| start + Duration::from_millis(ms);

        let health = StreamHealth::default();
        let mut watch = None;
        watch_capture(&mut watch, &health, 10, false, start);
        assert!(watch.is_none(), "no error, nothing to watch");

        health.report(&ErrorKind::BackendError.into());
        watch_capture(&mut watch, &health, 10, false, later(50));
        assert!(watch.is_some());
        watch_capture(&mut watch, &health, 12, false, later(100));
        assert!(watch.is_none(), "buffers still come");
        assert_eq!(health.lost(), None);

        health.report(&ErrorKind::BackendError.into());
        watch_capture(&mut watch, &health, 12, false, later(150));
        watch_capture(&mut watch, &health, 12, false, later(200));
        assert_eq!(health.lost(), None, "not yet");
        watch_capture(&mut watch, &health, 12, false, later(5_000));
        assert!(health.lost().is_some(), "nothing came for seconds");
    }

    /// Windows reports a changed default device as a stream to be reopened
    /// and keeps recording from the old one. That must not end a take.
    #[test]
    fn a_capture_stream_that_keeps_delivering_survives_a_changed_default_device() {
        let start = Instant::now();
        let health = StreamHealth::default();
        let mut watch = None;
        health.report(&ErrorKind::StreamInvalidated.into());
        for (tick, delivered) in (1..=40u64).zip(100..) {
            let now = start + Duration::from_millis(tick * 50);
            watch_capture(&mut watch, &health, delivered, false, now);
        }
        assert_eq!(health.lost(), None);
    }

    /// A host that repeats its error on every turn of its loop: the device
    /// that delivers nothing is still found out, the one that delivers is
    /// still kept.
    #[test]
    fn an_error_that_keeps_coming_is_judged_like_one_that_came_once() {
        let start = Instant::now();
        let dead = StreamHealth::default();
        let alive = StreamHealth::default();
        let (mut watch_dead, mut watch_alive) = (None, None);
        for tick in 0..=40u64 {
            let now = start + Duration::from_millis(tick * 50);
            dead.report(&ErrorKind::BackendError.into());
            alive.report(&ErrorKind::BackendError.into());
            watch_capture(&mut watch_dead, &dead, 12, false, now);
            watch_capture(&mut watch_alive, &alive, 12 + tick, false, now);
        }
        assert!(dead.lost().is_some());
        assert_eq!(alive.lost(), None);
    }

    /// Loopback capture gets nothing while the machine plays nothing.
    #[test]
    fn a_silent_loopback_capture_is_never_given_up() {
        let start = Instant::now();
        let health = StreamHealth::default();
        let mut watch = None;
        health.report(&ErrorKind::StreamInvalidated.into());
        for tick in 1..=200u64 {
            watch_capture(
                &mut watch,
                &health,
                7,
                true,
                start + Duration::from_millis(tick * 50),
            );
        }
        assert_eq!(health.lost(), None);
    }

    /// A collector that cannot keep up must cost samples, never time on the
    /// device's audio thread. With the old blocking send this test hangs.
    #[test]
    fn capture_drops_and_counts_instead_of_waiting_for_the_collector() {
        let mut rig = rig(1, 2);
        rig.capture.push(&[0.1f32, 0.1], same);
        rig.capture.push(&[0.2f32, 0.2, 0.2], same);
        rig.capture.push(&[0.3f32], same);
        assert_eq!(rig.dropped.load(Ordering::Relaxed), 4);
        assert_eq!(rig.chunks.try_recv().unwrap(), vec![0.1, 0.1]);

        // Room again: recording goes on, in the buffer that was turned away.
        rig.capture.push(&[0.4f32], same);
        assert_eq!(rig.chunks.try_recv().unwrap(), vec![0.4]);
        assert_eq!(rig.dropped.load(Ordering::Relaxed), 4);
    }

    #[test]
    fn capture_takes_nothing_once_the_recording_was_stopped() {
        let mut rig = rig(4, 2);
        rig.stop.store(true, Ordering::Relaxed);
        rig.capture.push(&[0.5f32], same);
        assert!(rig.chunks.try_recv().is_err());
        assert_eq!(rig.dropped.load(Ordering::Relaxed), 0);
    }

    #[test]
    fn dropped_samples_are_reported_as_time() {
        assert_eq!(dropped_secs(96_000, 48_000, 2), 1.0);
        assert_eq!(dropped_secs(24_000, 48_000, 1), 0.5);
        assert_eq!(dropped_secs(100, 0, 2), 0.0);
    }

    fn take(samples: &[f32], channels: u16) -> PeakAcc {
        let mut peaks = PeakAcc::with_limits(LIVE_PEAK_WINDOW_FRAMES, LIVE_PEAK_MAX_WINDOWS);
        // Capture hands the collector small chunks; feed it the same way.
        for chunk in samples.chunks(480 * channels as usize) {
            peaks.push(chunk, channels);
        }
        peaks
    }

    #[test]
    fn live_peaks_reports_duration_and_covers_the_whole_take() {
        // One second of mono at 8 kHz: loud first half, quiet second half.
        let samples: Vec<f32> = (0..8_000)
            .map(|i| if i < 4_000 { 0.8 } else { 0.1 })
            .collect();
        let (duration, peaks) = live_peaks(&take(&samples, 1), 8_000, 4, None, None);
        assert!((duration - 1.0).abs() < 1e-9);
        assert_eq!(peaks.len(), 8);
        assert!(peaks[1] > 0.7 && peaks[3] > 0.7);
        assert!(peaks[5] < 0.2 && peaks[7] < 0.2);
    }

    #[test]
    fn live_peaks_zooms_into_a_time_range() {
        let samples: Vec<f32> = (0..8_000)
            .map(|i| if i < 4_000 { 0.8 } else { 0.1 })
            .collect();
        let (duration, peaks) = live_peaks(&take(&samples, 1), 8_000, 4, Some(0.5), Some(1.0));
        assert!((duration - 1.0).abs() < 1e-9);
        assert!(
            peaks
                .as_chunks::<2>()
                .0
                .iter()
                .all(|p| p[1] < 0.2 && p[1] > 0.0),
            "{peaks:?}"
        );
    }

    #[test]
    fn live_peaks_is_silent_for_an_empty_take_or_an_empty_range() {
        let empty = PeakAcc::with_limits(LIVE_PEAK_WINDOW_FRAMES, LIVE_PEAK_MAX_WINDOWS);
        assert_eq!(
            live_peaks(&empty, 8_000, 3, None, None),
            (0.0, vec![0.0; 6])
        );

        let samples = vec![0.5f32; 800];
        let (duration, peaks) = live_peaks(&take(&samples, 1), 8_000, 3, Some(0.05), Some(0.05));
        assert!((duration - 0.1).abs() < 1e-9);
        assert!(peaks.iter().all(|&p| p == 0.0));
    }

    #[test]
    fn live_peaks_counts_stereo_frames_not_samples() {
        let samples = vec![0.5f32; 2 * 8_000];
        let (duration, _) = live_peaks(&take(&samples, 2), 8_000, 4, None, None);
        assert!((duration - 1.0).abs() < 1e-9);
    }
}
