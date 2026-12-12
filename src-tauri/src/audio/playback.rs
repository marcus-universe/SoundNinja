//! Playback: one audio thread that owns the output stream and every playing sound.
//!
//! Commands never touch the device. They send an [`AudioMsg`] to the thread
//! started by [`init_audio_thread`], which keeps one device stream open
//! across sounds and mixes every player into it. With one owner, play, stop
//! and seek take effect in the order they were sent, and a slow device open
//! blocks nobody but that thread.
//!
//! The thread also looks after its stream. It publishes the stream's format
//! so sounds are decoded to it and the mixer never resamples, and when the
//! device goes away it ends what was playing, tells the UI (`sound_error`)
//! and opens a new stream on the next play.

use rodio::buffer::SamplesBuffer;
use rodio::{self, ChannelCount, DeviceSinkBuilder, MixerDeviceSink, Player, SampleRate, Source};
use serde::Serialize;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};
use tauri::Emitter;

use super::devices::{is_default_name, resolve_output_device};
use super::health::{Probe, Pulse, Sign, StreamHealth};
use super::stream::PumpHandle;

// --- Global output volume (stored as f32 bits in an atomic) ---

static OUTPUT_VOLUME: AtomicU32 = AtomicU32::new(0x3F800000); // 1.0f32 bits

fn current_volume() -> f32 {
    f32::from_bits(OUTPUT_VOLUME.load(Ordering::Relaxed))
}

fn effective_volume(sound_volume: f32) -> f32 {
    (current_volume() * sound_volume.clamp(0.0, 1.0)).clamp(0.0, 1.0)
}

/// Set the master volume, 0–1; values outside are clamped. Sounds that are
/// playing follow at once, later ones start with it. Each sound's own gain is
/// multiplied on top. The value is stored even when the audio thread is not
/// running yet.
#[tauri::command(async)]
pub fn set_output_volume(volume: f32) {
    let volume = volume.clamp(0.0, 1.0);
    OUTPUT_VOLUME.store(volume.to_bits(), Ordering::Relaxed);
    // Best effort: sounds already running follow the slider too.
    let _ = send_msg(AudioMsg::SetVolume(volume));
}

// --- Duration query ---

/// Length of a sound file in seconds. Comes from the duration cache when the
/// file was seen before, else from the container headers, without decoding
/// audio. `0.0` when the container does not say. Fails when the file cannot
/// be opened or no decoder takes it.
#[tauri::command(async)]
pub fn get_sound_duration(sound_path: String) -> Result<f64, String> {
    probe_duration(&sound_path)
}

/// Track length from container metadata. Builds a decoder but never pulls
/// samples through it, so this only parses headers — a few buffered reads,
/// not the whole file.
fn probe_duration(sound_path: &str) -> Result<f64, String> {
    if let Some(secs) = super::cache::cached_duration(sound_path) {
        return Ok(secs);
    }
    let decoder = super::decode::open_decoder(sound_path)?;
    let secs = decoder
        .total_duration()
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0);
    if secs > 0.0 {
        super::cache::store_duration(sound_path, secs);
    }
    Ok(secs)
}

// --- Output format (what PCM buffers are pre-converted to) ---

static OUTPUT_RATE: AtomicU32 = AtomicU32::new(0);
static OUTPUT_CHANNELS: AtomicU32 = AtomicU32::new(0);

fn publish_output_format(rate: SampleRate, channels: ChannelCount) {
    OUTPUT_RATE.store(rate.get(), Ordering::Relaxed);
    OUTPUT_CHANNELS.store(channels.get() as u32, Ordering::Relaxed);
}

/// Format of the currently open stream, if one has ever been opened.
/// Callers that need it before first playback fall back to querying the device.
pub fn output_format() -> Option<(SampleRate, ChannelCount)> {
    let rate = SampleRate::new(OUTPUT_RATE.load(Ordering::Relaxed))?;
    let channels = ChannelCount::new(OUTPUT_CHANNELS.load(Ordering::Relaxed) as u16)?;
    Some((rate, channels))
}

/// PCM cache / decode target: stereo when ASIO channel mapping is on, otherwise
/// the device's native channel count.
pub fn mix_output_format(rate: SampleRate, channels: ChannelCount) -> (SampleRate, ChannelCount) {
    (rate, super::channel_map::mix_channels(channels))
}

// --- Identity of the open stream ---

/// What the open output stream was opened for and the format it runs at.
/// Published by the audio thread so `prepare_play` and the cache warmer can
/// pick the decode format without enumerating devices again (on PipeWire that
/// enumeration is a full server connect, on every play).
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct StreamIdent {
    /// Resolved display name of the device, never the "default" sentinel.
    device_name: String,
    host_name: Option<String>,
    /// True when the stream was opened with ASIO L/R mapping (max channels).
    mapped: bool,
    rate: SampleRate,
    channels: ChannelCount,
}

static STREAM_IDENT: Mutex<Option<StreamIdent>> = Mutex::new(None);

fn set_stream_ident(ident: Option<StreamIdent>) {
    // Poisoning cannot leave this plain value half-written; keep going.
    *STREAM_IDENT.lock().unwrap_or_else(|e| e.into_inner()) = ident;
}

/// True when a stream described by `ident` can serve a request for
/// `device_name` / `host_name` with the current channel-map setting. The
/// "default" sentinel matches whatever device is open on that host.
fn stream_matches(
    ident: &StreamIdent,
    device_name: &str,
    host_name: Option<&str>,
    mapped: bool,
) -> bool {
    let host_same = ident.host_name.as_deref() == host_name;
    let device_same = ident.device_name == device_name || is_default_name(device_name);
    host_same && device_same && ident.mapped == mapped
}

/// Device format of the open stream when it serves this device/host, else `None`.
pub(crate) fn stream_format_for(
    device_name: &str,
    host_name: Option<&str>,
) -> Option<(SampleRate, ChannelCount)> {
    let mapped = super::channel_map::output_enabled();
    let guard = STREAM_IDENT.lock().unwrap_or_else(|e| e.into_inner());
    guard
        .as_ref()
        .filter(|ident| stream_matches(ident, device_name, host_name, mapped))
        .map(|ident| (ident.rate, ident.channels))
}

/// Decode target for a play on this device: `(rate, channels, from_stream)`.
/// The open stream's own format wins; otherwise the device is asked.
fn resolve_play_format(
    device_name: &str,
    host_name: Option<&str>,
) -> Option<(SampleRate, ChannelCount, bool)> {
    if let Some((rate, channels)) = stream_format_for(device_name, host_name) {
        let (rate, channels) = mix_output_format(rate, channels);
        return Some((rate, channels, true));
    }
    // Do not ASIOInit a driver just to pick a decode format — that races the
    // audio thread and is a common Windows heap-corruption trigger.
    let (rate, device_ch) = if super::devices::is_asio_host_name(host_name) {
        output_format().or_else(|| Some((SampleRate::new(48_000)?, ChannelCount::new(2)?)))
    } else {
        super::devices::default_output_format(device_name, host_name).or_else(output_format)
    }?;
    let (rate, channels) = mix_output_format(rate, device_ch);
    Some((rate, channels, false))
}

/// Format the cache warmer should decode to so its keys match what a later
/// play asks for. Unlike a play this never guesses a format for ASIO: warming
/// a whole board into a guessed rate would be wasted work.
pub(crate) fn warm_format(
    device_name: Option<&str>,
    host_name: Option<&str>,
) -> Option<(SampleRate, ChannelCount)> {
    let Some(name) = device_name else {
        return output_format().map(|(rate, ch)| mix_output_format(rate, ch));
    };
    if super::devices::is_asio_host_name(host_name) && stream_format_for(name, host_name).is_none()
    {
        return output_format().map(|(rate, ch)| mix_output_format(rate, ch));
    }
    resolve_play_format(name, host_name).map(|(rate, channels, _)| (rate, channels))
}

fn unix_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

// --- Playing list snapshot (shared with frontend) ---

/// One playing sound as the frontend sees it. The list of these is the
/// payload of the `playing_changed` event and the answer of
/// [`get_playing_sounds`]. Times are seconds from the start of the file.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayingInfo {
    pub path: String,
    pub paused: bool,
    pub position_secs: f64,
    pub looping: bool,
    pub duration_secs: f64,
    /// True when `duration_secs` is the real decoded length (cached PCM, or a
    /// pump that decoded the whole file). False while it is header metadata,
    /// an estimate, or still growing.
    pub duration_exact: bool,
    /// Unix epoch milliseconds at which `position_secs` was sampled, so the
    /// frontend can extrapolate the playhead without polling.
    pub as_of_ms: u64,
}

static PLAYING_LIST: OnceLock<Mutex<Vec<PlayingInfo>>> = OnceLock::new();

fn playing_list() -> &'static Mutex<Vec<PlayingInfo>> {
    PLAYING_LIST.get_or_init(|| Mutex::new(Vec::new()))
}

fn sync_playing_list(app: &tauri::AppHandle, playing: &[PlayingSound]) {
    let snapshot: Vec<PlayingInfo> = playing
        .iter()
        .map(|s| PlayingInfo {
            path: s.path.clone(),
            paused: s.player.is_paused(),
            // get_pos() is relative to the current Source. After skip_duration
            // seek rebuilds, that starts at 0 — add origin for absolute time.
            position_secs: s.position_origin_secs + s.player.get_pos().as_secs_f64(),
            looping: s.looping,
            duration_secs: s.duration_secs,
            duration_exact: s.duration_exact,
            as_of_ms: unix_millis(),
        })
        .collect();
    if let Ok(mut guard) = playing_list().lock() {
        *guard = snapshot.clone();
    }
    let _ = app.emit("playing_changed", snapshot);
}

// --- Audio thread message ---

/// A command for the audio thread. The Tauri commands below send these; the
/// thread carries them out in the order they were sent, except that of
/// several seeks for the same sound that it finds waiting at once only the
/// last one is done.
pub enum AudioMsg {
    /// Play a sound. `overlap` = keep existing sounds running.
    Play {
        path: String,
        device_name: String,
        /// Optional audio host name (e.g. "WASAPI", "ASIO"). None = search all hosts.
        host_name: Option<String>,
        overlap: bool,
        ready: Ready,
        duration_secs: f64,
        /// Per-sound gain 0–1, multiplied with the master output volume.
        volume: f32,
        /// Restart from the start when this instance ends.
        looping: bool,
        /// When the message was queued; only read for `SN_PERF` timings.
        queued_at: Instant,
    },
    /// Open the output stream ahead of the first play so that play does not
    /// pay for the device open. Ignored while anything is playing.
    Prewarm {
        device_name: String,
        host_name: Option<String>,
    },
    /// Stop a single playing sound matched by its file path.
    StopOne {
        path: String,
    },
    /// Stop every playing sound.
    Stop,
    PauseOne {
        path: String,
    },
    ResumeOne {
        path: String,
    },
    PauseAll,
    ResumeAll,
    /// Seek the first matching (or only) playing sound.
    Seek {
        path: Option<String>,
        position_secs: f64,
    },
    /// Enable/disable seamless restart when the current sound ends.
    SetLoop {
        path: Option<String>,
        looping: bool,
    },
    /// Apply the master volume to sounds that are already running.
    SetVolume(f32),
    /// Update per-sound gain on already-playing instances of `path`.
    SetSoundVolume {
        path: String,
        volume: f32,
    },
    /// Settings changed the ASIO L/R map. Drop an idle stream so the next
    /// play opens at the new channel count.
    ApplyChannelMap,
}

// --- Global audio sender ---

static AUDIO_SENDER: OnceLock<Mutex<Option<Sender<AudioMsg>>>> = OnceLock::new();

fn audio_sender() -> &'static Mutex<Option<Sender<AudioMsg>>> {
    AUDIO_SENDER.get_or_init(|| Mutex::new(None))
}

fn send_msg(msg: AudioMsg) -> Result<(), String> {
    let guard = audio_sender().lock().map_err(|e| e.to_string())?;
    let tx = (*guard).clone().ok_or("Audio thread not initialized")?;
    tx.send(msg).map_err(|e| e.to_string())
}

// --- Audio stream wrapper ---

/// Persistent MixerDeviceSink kept alive across sounds on the same device.
/// Multiple Player instances connected to the same mixer play simultaneously.
struct AudioStream {
    device_sink: MixerDeviceSink,
    /// Device, host, channel-map state and the output format sources are
    /// pre-converted to, so the mixer never resamples.
    ident: StreamIdent,
    /// Set by the device when the stream ends underneath us (unplugged,
    /// disabled, sound server gone).
    health: Arc<StreamHealth>,
    /// Running while the device reported something that may have ended the
    /// stream, until it is known whether sound still goes through it.
    watch: Option<StreamWatch>,
    /// Whether the device took samples a moment ago, see [`stream_answers`].
    pulse: Pulse,
}

/// A look, repeated by the audio thread, at whether a stream in doubt still
/// plays.
struct StreamWatch {
    probe: Probe,
    /// Where the sounds stood at the last look, see [`moving_positions`].
    last: Vec<(String, Duration)>,
}

impl AudioStream {
    fn open(device_name: &str, host_name: Option<&str>) -> Result<Self, String> {
        let mapped = super::channel_map::output_enabled();
        let asio = super::devices::is_asio_host_name(host_name);
        // Hold the process-wide ASIO lock for load + create_buffers. Drop it
        // after the stream exists so the callback is not behind the mutex.
        let _asio_guard = asio.then(super::devices::lock_asio_api);
        let device = resolve_output_device(device_name, host_name).map_err(|e| e.to_string())?;
        let resolved_name =
            super::devices::device_display_name(&device).unwrap_or_else(|| device_name.to_owned());
        // The channel counts only feed the ASIO channel picker. Probing them on
        // other hosts cost two config queries per open and put non-ASIO device
        // names into the ASIO metadata list.
        if asio {
            let outs = super::devices::max_output_channels(&device).unwrap_or(0);
            let ins = super::devices::max_input_channels(&device).unwrap_or(0);
            super::devices::cache_asio_device_channels(&resolved_name, outs, ins);
        }
        // rodio's from_device() pins a 50ms Fixed buffer. ASIO drivers reject
        // or heap-corrupt on sizes outside their quantum — use Default instead.
        let mut builder = DeviceSinkBuilder::from_device(device).map_err(|e| e.to_string())?;
        if asio {
            builder = builder.with_buffer_size(rodio::cpal::BufferSize::Default);
        }
        let health = Arc::new(StreamHealth::default());
        let reporter = Arc::clone(&health);
        let device_sink = builder
            .with_error_callback(move |err| reporter.report(&err))
            .open_stream()
            .map_err(|e| e.to_string())?;
        let sample_rate = device_sink.config().sample_rate();
        let channels = device_sink.config().channel_count();
        publish_output_format(sample_rate, channels);
        let ident = StreamIdent {
            device_name: resolved_name,
            host_name: host_name.map(str::to_owned),
            mapped,
            rate: sample_rate,
            channels,
        };
        set_stream_ident(Some(ident.clone()));
        let (pulse, heartbeat) = Pulse::new(channels, sample_rate);
        device_sink.mixer().add(heartbeat);
        Ok(Self {
            device_sink,
            ident,
            health,
            watch: None,
            pulse,
        })
    }
}

/// Path and position of every sound that is not paused. Their positions only
/// advance while the device takes samples from the mixer (a source that has
/// run dry hands out silence, so its position moves all the same).
fn moving_positions(playing: &[PlayingSound]) -> Vec<(String, Duration)> {
    playing
        .iter()
        .filter(|sound| !sound.player.is_paused())
        .map(|sound| (sound.path.clone(), sound.player.get_pos()))
        .collect()
}

/// What two looks at the playing sounds, one after the other, say about the
/// stream under them. A sound that was not there at the first look counts
/// from its start.
fn sign_of_life(before: &[(String, Duration)], now: &[(String, Duration)]) -> Sign {
    if now.is_empty() {
        return Sign::Unknown;
    }
    let advanced = now.iter().any(|(path, position)| {
        let was = before
            .iter()
            .find(|(known, _)| known == path)
            .map_or(Duration::ZERO, |(_, at)| *at);
        *position > was
    });
    if advanced {
        Sign::Moved
    } else {
        Sign::Still
    }
}

/// One look at a stream that reported an error which may have ended it (see
/// [`super::health`]): do the playing sounds still advance? Declares the
/// stream lost when they have not for too long. `positions` is only asked
/// while there is a doubt to settle.
fn look_at_stream(
    watch: &mut Option<StreamWatch>,
    health: &StreamHealth,
    positions: impl FnOnce() -> Vec<(String, Duration)>,
    now: Instant,
) {
    let fresh_doubt = health.take_doubt();
    let Some(running) = watch.as_mut() else {
        if fresh_doubt {
            *watch = Some(StreamWatch {
                probe: Probe::start(now),
                last: positions(),
            });
        }
        return;
    };
    let current = positions();
    let sign = sign_of_life(&running.last, &current);
    running.last = current;
    match running.probe.look(now, sign, fresh_doubt) {
        Some(true) => *watch = None,
        Some(false) => {
            *watch = None;
            health.declare_lost();
        }
        None => {}
    }
}

/// [`look_at_stream`] for the open stream. Called on every turn of the audio
/// thread; costs nothing while no error came in.
fn watch_stream(stream: &mut Option<AudioStream>, playing: &[PlayingSound]) {
    if let Some(open) = stream.as_mut() {
        let now = Instant::now();
        open.pulse.feel(now);
        look_at_stream(
            &mut open.watch,
            &open.health,
            || moving_positions(playing),
            now,
        );
    }
}

/// Whether nothing puts the stream in question at the moment: no error that
/// may have ended it, no watch under way, not due to be reopened.
fn stream_steady(stream: &AudioStream) -> bool {
    stream.watch.is_none() && stream.health.steady()
}

/// Whether the stream can be waited on: nothing puts it in question, and the
/// device took samples a moment ago.
///
/// The second half is for a stream that ended without reporting anything,
/// and for an error report that is still on its way. It narrows that gap to
/// the moment a pulse stays valid and does not close it: a stream can still
/// end between this look and the wait that follows.
fn stream_answers(stream: &mut AudioStream, now: Instant) -> bool {
    stream.pulse.feel(now);
    stream_steady(stream) && stream.pulse.beating(now)
}

/// Stops everything that plays and tells the frontend, sound by sound.
fn end_all_playing(app: &tauri::AppHandle, playing: &mut Vec<PlayingSound>) {
    for s in playing.drain(..) {
        s.ready.cancel();
        s.player.stop();
        let _ = app.emit("sound_finished", s.path);
    }
}

/// What the frontend is told when a sound cannot be heard (`sound_error`).
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SoundError {
    /// `deviceLost`: the device went away while it was playing.
    /// `deviceUnavailable`: it could not be opened for a play.
    kind: &'static str,
    /// Name of the device; may be the "default" sentinel when it never opened.
    device: String,
    /// What the audio backend said, for the details of the message.
    detail: String,
}

/// Closes a stream whose device went away. Returns the device's name and what
/// it reported, `None` when the stream is fine or there is none.
fn take_lost_stream(stream: &mut Option<AudioStream>) -> Option<(String, String)> {
    let open = stream.as_ref()?;
    let detail = open.health.lost()?;
    let device = open.ident.device_name.clone();
    close_stream(stream);
    Some((device, detail))
}

/// Ends what played on a stream whose device went away, and says so.
///
/// The players of such a stream are never drained again, so their sounds
/// would stay lit in the UI for good. The next play opens a stream anew; with
/// the "default" device that is whatever the system switched to.
fn end_lost_stream(
    app: &tauri::AppHandle,
    stream: &mut Option<AudioStream>,
    playing: &mut Vec<PlayingSound>,
) {
    let Some((device, detail)) = take_lost_stream(stream) else {
        return;
    };
    eprintln!("Audio device '{device}' is gone: {detail}");
    // Nothing was playing: nothing to tell. The next play just reopens.
    if playing.is_empty() {
        return;
    }
    end_all_playing(app, playing);
    let _ = app.emit(
        "sound_error",
        SoundError {
            kind: "deviceLost",
            device,
            detail,
        },
    );
    sync_playing_list(app, playing);
}

/// The look the audio thread takes at its stream on every turn: follow up on
/// doubtful errors, then end what played on a stream that is gone.
fn check_stream(
    app: &tauri::AppHandle,
    stream: &mut Option<AudioStream>,
    playing: &mut Vec<PlayingSound>,
) {
    watch_stream(stream, playing);
    end_lost_stream(app, stream, playing);
}

/// Drop the stream and withdraw its published identity in one step, so no
/// caller can pick a decode format from a stream that is already gone.
fn close_stream(stream: &mut Option<AudioStream>) {
    *stream = None;
    set_stream_ident(None);
}

// --- Playing sound slot ---

struct PlayingSound {
    player: Player,
    /// Original file path — sent back in the `sound_finished` event so the
    /// frontend can deactivate exactly the sound that finished.
    path: String,
    looping: bool,
    /// Known duration used to clamp seeks away from EOF (avoids empty source).
    duration_secs: f64,
    /// `duration_secs` is the decoded length, not a header value or estimate.
    duration_exact: bool,
    /// Absolute file offset corresponding to player position 0 (set on seek).
    position_origin_secs: f64,
    ready: Ready,
    /// Per-sound gain 0–1 (master is applied separately).
    sound_volume: f32,
}

/// Fully cached PCM, or a live progressive pump.
#[derive(Clone)]
pub enum Ready {
    Cached(SamplesBuffer),
    Growing(PumpHandle),
}

impl Ready {
    fn cancel(&self) {
        if let Self::Growing(h) = self {
            h.cancel();
        }
    }

    /// Swap a finished pump for the buffer it stored in the PCM cache and
    /// return that buffer's exact duration. Restarts (loops) then share the
    /// cached samples instead of copying the pump's chunks every time.
    /// `None` when there is nothing to swap: already cached, still decoding,
    /// or the result was too large to be kept.
    fn settle(&mut self) -> Option<f64> {
        let Self::Growing(h) = self else { return None };
        if !h.is_done() {
            return None;
        }
        let (rate, channels) = h.format();
        let (buffer, duration) = super::pcm::peek(h.path(), rate, channels)?;
        *self = Self::Cached(buffer);
        Some(duration)
    }

    /// Queue this sound from its start. Both variants share their samples:
    /// a cached buffer by `Arc`, a pump through its published chunks.
    fn append_to(&self, player: &Player, dst_ch: ChannelCount) {
        match self {
            Self::Cached(buf) => append_mapped(player, buf.clone(), dst_ch),
            Self::Growing(h) => append_mapped(player, h.source(), dst_ch),
        }
    }
}

/// Follow the pump's view of the track length. While it decodes, the length
/// only grows (metadata, then the buffer); once the whole file is decoded the
/// real length replaces the estimate, even when that is shorter. Returns
/// whether anything the frontend sees changed.
fn adopt_pump_duration(s: &mut PlayingSound) -> bool {
    let Ready::Growing(h) = &s.ready else {
        return false;
    };
    let duration = h.duration_secs();
    if h.is_complete() && duration > 0.0 {
        let changed = !s.duration_exact || duration != s.duration_secs;
        s.duration_secs = duration;
        s.duration_exact = true;
        return changed;
    }
    if duration > s.duration_secs {
        s.duration_secs = duration;
        return true;
    }
    false
}

fn append_mapped<S: Source + Send + 'static>(player: &Player, source: S, dst_ch: ChannelCount) {
    if super::channel_map::output_enabled() {
        player.append(super::channel_map::ChannelScatter::new(
            source,
            dst_ch.get(),
        ));
    } else {
        player.append(source);
    }
}

// --- Helpers ---

/// Cache hit is instant. Miss starts a pump and waits only for preroll (~300 ms).
pub fn prepare_play(
    path: &str,
    device_name: &str,
    host_name: Option<&str>,
) -> Result<(Ready, f64), String> {
    let started = Instant::now();
    let (rate, channels, from_stream) = resolve_play_format(device_name, host_name)
        .ok_or_else(|| "Cannot resolve output format".to_string())?;
    let format_ms = crate::perf::ms_since(started);
    if let Some((buffer, duration)) = super::pcm::peek(path, rate, channels) {
        if duration > 0.0 {
            super::cache::store_duration(path, duration);
        }
        crate::perf::log(|| {
            format!(
                "prepare_play cache=hit format={format_ms:.2}ms (from open stream: {from_stream}) \
                 total={:.2}ms '{path}'",
                crate::perf::ms_since(started)
            )
        });
        return Ok((Ready::Cached(buffer), duration));
    }
    let preroll_started = Instant::now();
    let handle = super::stream::start(path.to_owned(), rate, channels)?;
    crate::perf::log(|| {
        format!(
            "prepare_play cache=miss format={format_ms:.2}ms (from open stream: {from_stream}) \
             preroll={:.2}ms total={:.2}ms '{path}'",
            crate::perf::ms_since(preroll_started),
            crate::perf::ms_since(started)
        )
    });
    let duration = handle
        .duration_secs()
        .max(super::cache::cached_duration(path).unwrap_or(0.0));
    if duration > 0.0 {
        super::cache::store_duration(path, duration);
    }
    Ok((Ready::Growing(handle), duration))
}

/// Whether an open stream can take the next play.
///
/// `serves` is whether it was opened for the device the play asks for. A
/// stream that asked to be opened anew (`outdated`) is kept while sounds play
/// on it: it usually still carries them, and closing it would cut them off.
/// With nothing playing (`idle`) it is replaced, which on Windows is what
/// makes the next sound come out of a newly chosen default device.
fn stream_usable(serves: bool, lost: bool, outdated: bool, idle: bool) -> bool {
    serves && !lost && !(outdated && idle)
}

/// Closes the open stream unless it can take a play on `device_name` /
/// `host_name`. Returns whether a stream was closed. Sounds that still play
/// were on it; the caller has to end them, nothing drains them any more.
fn release_unusable_stream(
    stream: &mut Option<AudioStream>,
    device_name: &str,
    host_name: Option<&str>,
    idle: bool,
) -> bool {
    let mapped = super::channel_map::output_enabled();
    let Some(open) = stream.as_ref() else {
        return false;
    };
    let serves = stream_matches(&open.ident, device_name, host_name, mapped);
    if stream_usable(
        serves,
        open.health.lost().is_some(),
        open.health.outdated(),
        idle,
    ) {
        return false;
    }
    close_stream(stream);
    true
}

/// Opens the stream for `device_name` / `host_name` if none is open.
/// `after_close`: a stream was closed just before, and the device is given a
/// moment to let go of it.
fn open_stream(
    stream: &mut Option<AudioStream>,
    device_name: &str,
    host_name: Option<&str>,
    after_close: bool,
) -> Result<(), String> {
    if stream.is_some() {
        return Ok(());
    }
    if after_close {
        let asio = super::devices::is_asio_host_name(host_name);
        thread::sleep(Duration::from_millis(if asio { 250 } else { 100 }));
    }
    *stream = Some(AudioStream::open(device_name, host_name)?);
    Ok(())
}

/// Ensures the stream targets `device_name`/`host_name`, reopening only when
/// it has to (see [`stream_usable`]). For callers with nothing playing; a
/// play goes through the two steps itself, to end the sounds of a stream it
/// closes.
fn ensure_stream(
    stream: &mut Option<AudioStream>,
    device_name: &str,
    host_name: Option<&str>,
) -> Result<(), String> {
    let released = release_unusable_stream(stream, device_name, host_name, true);
    open_stream(stream, device_name, host_name, released)
}

/// Pause after stopping players in a non-overlap play. See the Play handler.
const STOP_SETTLE: Duration = Duration::from_millis(10);

/// Whether opening the output stream ahead of the first play is safe on this
/// host. ASIO drivers are exclusive and must only be loaded for a real play.
/// On Linux only the sound servers share a device; a raw ALSA or JACK stream
/// would hold the device (or a JACK port) while the app sits idle.
fn prewarm_allowed(os: &str, host_name: Option<&str>) -> bool {
    if super::devices::is_asio_host_name(host_name) {
        return false;
    }
    match os {
        "windows" | "macos" => true,
        "linux" => host_name.map(str::trim).is_some_and(|h| {
            h.eq_ignore_ascii_case("pipewire") || h.eq_ignore_ascii_case("pulseaudio")
        }),
        _ => false,
    }
}

/// True when a `Prewarm` sent now would be acted on: the host allows it and
/// nothing is playing. The cache warmer uses this to decide whether waiting
/// for the stream's format is worthwhile.
pub(crate) fn prewarm_expected(host_name: Option<&str>) -> bool {
    prewarm_allowed(std::env::consts::OS, host_name)
        && playing_list().lock().map(|g| g.is_empty()).unwrap_or(false)
}

/// Diagnostics that are only useful while developing; silent in release builds.
fn debug_log(message: impl FnOnce() -> String) {
    if cfg!(debug_assertions) {
        eprintln!("{}", message());
    }
}

/// Non-blocking recv when sounds are playing; blocking recv when idle.
fn recv_msg(rx: &Receiver<AudioMsg>, is_playing: bool) -> Result<Option<AudioMsg>, ()> {
    if is_playing {
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(msg) => Ok(Some(msg)),
            Err(RecvTimeoutError::Timeout) => Ok(None),
            Err(RecvTimeoutError::Disconnected) => Err(()),
        }
    } else {
        rx.recv().map(Some).map_err(|_| ())
    }
}

/// Drop obsolete Seek messages so Stop/Play are not stuck behind a scrub flood.
/// Keeps message order; for each seek path key, only the latest Seek remains.
fn coalesce_seeks(batch: &mut Vec<AudioMsg>) {
    if batch.len() < 2 {
        return;
    }
    let mut drop_idx = vec![false; batch.len()];
    for i in 0..batch.len() {
        let key_i = match &batch[i] {
            AudioMsg::Seek { path, .. } => Some(path.clone()),
            _ => None,
        };
        let Some(key_i) = key_i else { continue };
        drop_idx[i] = batch[i + 1..]
            .iter()
            .any(|later| matches!(later, AudioMsg::Seek { path, .. } if *path == key_i));
    }
    let mut kept = Vec::with_capacity(batch.len());
    for (i, msg) in batch.drain(..).enumerate() {
        if !drop_idx[i] {
            kept.push(msg);
        }
    }
    *batch = kept;
}

/// Clamp seek away from EOF so the source is not exhausted.
fn clamp_seek_pos(position_secs: f64, duration_secs: f64) -> f64 {
    let max_pos = if duration_secs > 0.08 {
        duration_secs - 0.05
    } else {
        0.0
    };
    position_secs.clamp(0.0, max_pos.max(0.0))
}

/// Seek playing slot: prefer in-place demuxer seek; rebuild only on failure.
fn seek_playing_slot(
    playing: &mut [PlayingSound],
    i: usize,
    stream: &mut AudioStream,
    position_secs: f64,
) {
    let was_paused = playing[i].player.is_paused();
    adopt_pump_duration(&mut playing[i]);
    let mut duration_secs = playing[i].duration_secs;
    // Audio can only land inside decoded samples while the pump is still
    // filling. Timeline duration (metadata) stays on PlayingSound; seek target
    // is clamped to ready so the emitted playhead is not a fake 100%.
    let max_pos = match &playing[i].ready {
        Ready::Growing(h) if !h.is_done() => {
            let ready = h.ready_secs();
            if duration_secs > 0.0 {
                ready.min(duration_secs)
            } else {
                ready
            }
        }
        _ => duration_secs,
    };
    let clamped = clamp_seek_pos(position_secs, max_pos);
    let target = Duration::from_secs_f64(clamped);

    // 1) In-place seek while playing (typically 0–5 ms when supported).
    //    Skip when paused: rodio applies seek via periodic_access which needs
    //    sample pulls, and briefly unpausing would click. Rebuild instead.
    //    Skip as well unless the stream is known to run: rodio waits for the
    //    device to take samples before it answers, without a time limit, and
    //    a stream that has ended never takes any. This thread would hang and
    //    with it every play and stop that follows.
    if !was_paused && stream_answers(stream, Instant::now()) {
        let in_place_ok = playing[i].player.try_seek(target).is_ok()
            && (playing[i].player.get_pos().as_secs_f64() - clamped).abs() <= 0.35;
        if in_place_ok {
            // Player::try_seek sets absolute get_pos — no origin offset needed.
            playing[i].position_origin_secs = 0.0;
            return;
        }
    }

    // 2) Rebuild from the cached buffer or the live pump. Never full-decode here.
    let file_path = playing[i].path.clone();
    let looping = playing[i].looping;
    let ready = playing[i].ready.clone();
    if duration_secs <= 0.0 {
        duration_secs = match &ready {
            Ready::Cached(b) => b.total_duration().map(|d| d.as_secs_f64()).unwrap_or(0.0),
            Ready::Growing(h) => h.duration_secs(),
        };
    }

    let new_player = Player::connect_new(stream.device_sink.mixer());
    new_player.set_volume(effective_volume(playing[i].sound_volume));
    let origin = match &ready {
        Ready::Cached(buf) => {
            let mut source = buf.clone();
            match source.try_seek(target) {
                Ok(()) => {
                    append_mapped(&new_player, source, stream.ident.channels);
                    clamped
                }
                Err(_) if clamped < 2.0 => {
                    append_mapped(
                        &new_player,
                        buf.clone().skip_duration(Duration::from_secs_f64(clamped)),
                        stream.ident.channels,
                    );
                    clamped
                }
                Err(e) => {
                    eprintln!("Seek unsupported at {clamped:.2}s for '{file_path}': {e}");
                    return;
                }
            }
        }
        Ready::Growing(h) => {
            let mut source = h.source();
            let _ = source.try_seek(target);
            append_mapped(&new_player, source, stream.ident.channels);
            clamped
        }
    };

    if was_paused {
        new_player.pause();
    }
    let sound_volume = playing[i].sound_volume;
    let duration_exact = playing[i].duration_exact;
    let old = std::mem::replace(
        &mut playing[i],
        PlayingSound {
            player: new_player,
            path: file_path,
            looping,
            duration_secs,
            duration_exact,
            position_origin_secs: origin,
            ready,
            sound_volume,
        },
    );
    old.player.stop();
}

// --- Audio thread ---

/// Start the audio thread and install the channel its commands go through.
/// Called once from the app's setup; until then every playback command fails
/// with `Audio thread not initialized`. The thread owns the output stream and
/// all players and emits `playing_changed`, `sound_finished` and `sound_error`
/// on `app_handle`. It ends when the channel closes.
pub fn init_audio_thread(app_handle: tauri::AppHandle) {
    let (tx, rx) = channel::<AudioMsg>();
    *audio_sender().lock().expect("mutex poisoned") = Some(tx);

    thread::spawn(move || {
        let mut stream: Option<AudioStream> = None;
        let mut playing: Vec<PlayingSound> = Vec::new();

        loop {
            check_stream(&app_handle, &mut stream, &mut playing);

            let mut finished_any = false;
            // Adopt metadata/hint, or the exact length once the pump reached
            // EOF. Runs before the restart pass below, which may replace a
            // finished pump with its cached buffer.
            for s in &mut playing {
                finished_any |= adopt_pump_duration(s);
            }

            // Drain naturally-finished sounds and notify frontend.
            let mut i = 0;
            while i < playing.len() {
                if playing[i].player.empty() {
                    if playing[i].looping {
                        let was_paused = playing[i].player.is_paused();
                        let sink_pos = playing[i].player.get_pos().as_secs_f64();
                        playing[i].position_origin_secs = -sink_pos;
                        if let Some(exact) = playing[i].ready.settle() {
                            playing[i].duration_secs = exact;
                            playing[i].duration_exact = true;
                        }
                        let dst_ch = stream.as_ref().map(|s| s.ident.channels);
                        if let Some(ch) = dst_ch {
                            playing[i].ready.append_to(&playing[i].player, ch);
                        }
                        if was_paused {
                            playing[i].player.pause();
                        }
                        finished_any = true;
                        i += 1;
                    } else {
                        let finished = playing.remove(i);
                        let _ = app_handle.emit("sound_finished", finished.path);
                        finished_any = true;
                    }
                } else {
                    i += 1;
                }
            }
            if finished_any {
                sync_playing_list(&app_handle, &playing);
            }

            // Use timeout-based recv while sounds are active so we keep draining.
            let is_playing = !playing.is_empty();

            let first = match recv_msg(&rx, is_playing) {
                Ok(Some(msg)) => msg,
                Ok(None) => continue, // timeout — loop back to drain check
                Err(()) => break,     // channel closed
            };
            let mut batch = vec![first];
            while let Ok(m) = rx.try_recv() {
                batch.push(m);
            }
            coalesce_seeks(&mut batch);
            // While idle this thread sleeps in `recv`, so a device that went
            // away in that time is only noticed now.
            check_stream(&app_handle, &mut stream, &mut playing);

            for msg in batch {
                match msg {
                    AudioMsg::Stop => {
                        end_all_playing(&app_handle, &mut playing);
                        sync_playing_list(&app_handle, &playing);
                    }

                    AudioMsg::StopOne { path } => {
                        if let Some(pos) = playing.iter().position(|s| s.path == path) {
                            let s = playing.remove(pos);
                            s.ready.cancel();
                            s.player.stop();
                            let _ = app_handle.emit("sound_finished", s.path);
                            sync_playing_list(&app_handle, &playing);
                        }
                    }

                    AudioMsg::PauseOne { path } => {
                        if let Some(s) = playing.iter().find(|s| s.path == path) {
                            s.player.pause();
                            sync_playing_list(&app_handle, &playing);
                        }
                    }

                    AudioMsg::ResumeOne { path } => {
                        if let Some(s) = playing.iter().find(|s| s.path == path) {
                            s.player.play();
                            sync_playing_list(&app_handle, &playing);
                        }
                    }

                    AudioMsg::PauseAll => {
                        for s in &playing {
                            s.player.pause();
                        }
                        sync_playing_list(&app_handle, &playing);
                    }

                    AudioMsg::ResumeAll => {
                        for s in &playing {
                            s.player.play();
                        }
                        sync_playing_list(&app_handle, &playing);
                    }

                    AudioMsg::Play {
                        path,
                        device_name,
                        host_name,
                        overlap,
                        mut ready,
                        mut duration_secs,
                        volume,
                        looping,
                        queued_at,
                    } => {
                        if !overlap && !playing.is_empty() {
                            end_all_playing(&app_handle, &mut playing);
                            // The mixer stays open across sounds, so there is no
                            // device to wait for. A short pause only lets the
                            // stopped players leave the mixer before the new one
                            // starts; with nothing stopped there is nothing to wait on.
                            thread::sleep(STOP_SETTLE);
                        }

                        // A device that went away while this play was on its way:
                        // its sounds are ended, and the user told, before the new
                        // one goes to a stream opened anew.
                        end_lost_stream(&app_handle, &mut stream, &mut playing);
                        let host = host_name.as_deref();
                        let released = release_unusable_stream(
                            &mut stream,
                            &device_name,
                            host,
                            playing.is_empty(),
                        );
                        if released {
                            // Another device was picked for this play. The sounds
                            // still playing were on the stream that is closed now
                            // and would stay lit for good.
                            end_all_playing(&app_handle, &mut playing);
                        }

                        if let Err(e) = open_stream(&mut stream, &device_name, host, released) {
                            eprintln!("Failed to open audio device: {}", e);
                            ready.cancel();
                            let _ = app_handle.emit(
                                "sound_error",
                                SoundError {
                                    kind: "deviceUnavailable",
                                    device: device_name.clone(),
                                    detail: e,
                                },
                            );
                            // The frontend marked this sound active when it sent the
                            // play; without this it would stay lit forever.
                            let _ = app_handle.emit("sound_finished", path);
                            sync_playing_list(&app_handle, &playing);
                            continue;
                        }

                        let st = stream.as_ref().expect("open_stream guarantees Some on Ok");
                        let new_player = Player::connect_new(st.device_sink.mixer());
                        let sound_volume = volume.clamp(0.0, 1.0);
                        new_player.set_volume(effective_volume(sound_volume));
                        // Cached PCM is the whole decoded file. A pump only knows
                        // the real length once it reaches the end; a short clip
                        // may already be there (and in the cache) by now.
                        let mut duration_exact = matches!(ready, Ready::Cached(_));
                        if let Some(exact) = ready.settle() {
                            duration_secs = exact;
                            duration_exact = true;
                        }
                        ready.append_to(&new_player, st.ident.channels);
                        crate::perf::log(|| {
                            format!(
                                "play message->appended {:.2}ms '{path}'",
                                crate::perf::ms_since(queued_at)
                            )
                        });
                        playing.push(PlayingSound {
                            player: new_player,
                            path: path.clone(),
                            looping,
                            duration_secs,
                            duration_exact,
                            position_origin_secs: 0.0,
                            ready,
                            sound_volume,
                        });
                        let keep: Vec<String> = playing.iter().map(|s| s.path.clone()).collect();
                        super::pcm::evict_idle(&keep);
                        sync_playing_list(&app_handle, &playing);
                    }

                    AudioMsg::Seek {
                        path,
                        position_secs,
                    } => {
                        let idx = match path.as_deref() {
                            Some(p) => playing.iter().position(|s| s.path == p),
                            None => (!playing.is_empty()).then_some(0),
                        };
                        if let (Some(i), Some(st)) = (idx, stream.as_mut()) {
                            seek_playing_slot(&mut playing, i, st, position_secs);
                            sync_playing_list(&app_handle, &playing);
                        }
                    }

                    AudioMsg::SetVolume(_) => {
                        for s in &playing {
                            s.player.set_volume(effective_volume(s.sound_volume));
                        }
                    }

                    AudioMsg::SetSoundVolume { path, volume } => {
                        let volume = volume.clamp(0.0, 1.0);
                        for s in &mut playing {
                            if s.path == path {
                                s.sound_volume = volume;
                                s.player.set_volume(effective_volume(volume));
                            }
                        }
                    }

                    AudioMsg::SetLoop { path, looping } => {
                        let targets: Vec<usize> = match path.as_deref() {
                            Some(p) => playing
                                .iter()
                                .enumerate()
                                .filter(|(_, s)| s.path == p)
                                .map(|(i, _)| i)
                                .collect(),
                            None => (0..playing.len()).collect(),
                        };
                        for i in targets {
                            playing[i].looping = looping;
                        }
                        sync_playing_list(&app_handle, &playing);
                    }

                    AudioMsg::ApplyChannelMap => {
                        if playing.is_empty() && stream.is_some() {
                            thread::sleep(Duration::from_millis(100));
                            close_stream(&mut stream);
                        }
                    }

                    AudioMsg::Prewarm {
                        device_name,
                        host_name,
                    } => {
                        let host = host_name.as_deref();
                        if playing.is_empty() && prewarm_allowed(std::env::consts::OS, host) {
                            // Best effort: a device that cannot be opened now is
                            // reported by the play that actually needs it.
                            if let Err(e) = ensure_stream(&mut stream, &device_name, host) {
                                debug_log(|| format!("[audio] prewarm skipped: {e}"));
                            }
                        }
                    }
                }
            } // for msg in batch
        }
        // The command channel closed (shutdown): withdraw the stream's
        // identity together with the stream itself.
        close_stream(&mut stream);
    });
}

// --- Tauri commands ---

/// Decode on the calling thread, then hand a ready buffer to the audio thread.
/// Used by the record-editor preview (already on a worker) and by [`play_sound`].
pub fn enqueue_play(
    sound_path: String,
    device_name: String,
    host_name: Option<String>,
    overlap: bool,
    volume: f32,
    looping: bool,
) -> Result<f64, String> {
    let (ready, duration) = prepare_play(&sound_path, &device_name, host_name.as_deref())?;
    send_msg(AudioMsg::Play {
        path: sound_path,
        device_name,
        host_name,
        overlap,
        ready,
        duration_secs: duration,
        volume,
        looping,
        queued_at: Instant::now(),
    })?;
    Ok(duration)
}

/// Ask the audio thread to open the output stream for this device now.
pub(crate) fn request_prewarm(device_name: &str, host_name: Option<&str>) {
    let _ = send_msg(AudioMsg::Prewarm {
        device_name: device_name.to_owned(),
        host_name: host_name.map(str::to_owned),
    });
}

/// Start a sound, or stop it when `active` says its pad is already lit: then
/// the playing instance of `sound_path` is stopped and `0.0` returned.
///
/// Otherwise the file is prepared on the blocking pool (a cache hit, or the
/// preroll of a decode pump) and queued for the audio thread. Returns the
/// best known length in seconds, `0.0` when unknown. `overlap` false stops
/// everything else first. `volume` is the sound's own gain, 0–1, default 1;
/// `looping` defaults to false.
///
/// Fails when the output format cannot be resolved, when the file gives no
/// samples (it cannot be opened or decoded, or nothing arrives within the
/// preroll timeout) or when the audio thread is not running. A device that
/// cannot be opened is not an error here: the audio thread finds out later
/// and emits `sound_error`, then `sound_finished` for this sound.
#[tauri::command]
pub async fn play_sound(
    sound_path: String,
    device_name: String,
    host_name: Option<String>,
    active: bool,
    overlap: bool,
    volume: Option<f32>,
    looping: Option<bool>,
) -> Result<f64, String> {
    if active {
        send_msg(AudioMsg::StopOne { path: sound_path })?;
        return Ok(0.0);
    }
    let volume = volume.unwrap_or(1.0).clamp(0.0, 1.0);
    let looping = looping.unwrap_or(false);
    crate::task::run_blocking(move || {
        enqueue_play(sound_path, device_name, host_name, overlap, volume, looping)
    })
    .await
}

/// Set one sound's own gain, 0–1 (clamped), on every playing instance of
/// `sound_path`; the master volume is multiplied on top. Does nothing when
/// the sound is not playing. `Err` only when the audio thread is not running.
#[tauri::command(async)]
pub fn set_sound_volume(sound_path: String, volume: f32) -> Result<(), String> {
    send_msg(AudioMsg::SetSoundVolume {
        path: sound_path,
        volume: volume.clamp(0.0, 1.0),
    })
}

/// Pause `sound_path` where it is. With several instances of it playing,
/// only the first is paused. A path that is not playing is ignored. `Err`
/// only when the audio thread is not running.
#[tauri::command(async)]
pub fn pause_sound(sound_path: String) -> Result<(), String> {
    send_msg(AudioMsg::PauseOne { path: sound_path })
}

/// Go on with a sound paused by [`pause_sound`]. Like it, this reaches only
/// the first playing instance of `sound_path` and ignores unknown paths.
#[tauri::command(async)]
pub fn resume_sound(sound_path: String) -> Result<(), String> {
    send_msg(AudioMsg::ResumeOne { path: sound_path })
}

/// Pause every playing sound where it is. `Err` only when the audio thread
/// is not running.
#[tauri::command(async)]
pub fn pause_all() -> Result<(), String> {
    send_msg(AudioMsg::PauseAll)
}

/// Go on with every paused sound. `Err` only when the audio thread is not
/// running.
#[tauri::command(async)]
pub fn resume_all() -> Result<(), String> {
    send_msg(AudioMsg::ResumeAll)
}

/// Stop every playing sound and cancel the decodes still running for them.
/// The frontend gets one `sound_finished` per sound. `Err` only when the
/// audio thread is not running.
#[tauri::command(async)]
pub fn stop_all() -> Result<(), String> {
    send_msg(AudioMsg::Stop)
}

/// What is playing, as the audio thread last published it: the same list
/// the latest `playing_changed` event carried. Positions are as of each
/// entry's `as_of_ms`, not of this call. Empty when nothing plays.
#[tauri::command(async)]
pub fn get_playing_sounds() -> Vec<PlayingInfo> {
    playing_list().lock().map(|g| g.clone()).unwrap_or_default()
}

/// Move the playhead of `sound_path` to `position_secs` (seconds from the
/// start of the file); without a path, of the first sound in the playing
/// list. The position is clamped to just before the end, and to what is
/// decoded so far while the file is still being decoded. Does nothing when
/// the sound is not playing. Safe to call in a burst while scrubbing: of the
/// seeks the audio thread finds waiting for one sound only the last is
/// carried out.
#[tauri::command(async)]
pub fn seek_playing(position_secs: f64, sound_path: Option<String>) -> Result<(), String> {
    send_msg(AudioMsg::Seek {
        path: sound_path,
        position_secs,
    })
}

/// Turn looping on or off for every playing instance of `sound_path`, or
/// for all playing sounds when no path is given. A looping sound starts
/// again from the beginning when it ends instead of finishing.
#[tauri::command(async)]
pub fn set_playing_loop(looping: bool, sound_path: Option<String>) -> Result<(), String> {
    send_msg(AudioMsg::SetLoop {
        path: sound_path,
        looping,
    })
}

/// Store the L/R channel map (see [`super::channel_map::configure`] for the
/// arguments) and ask the audio thread to close its stream, so that the next
/// play opens one that fits.
///
/// The stream is only closed while nothing plays. If `enabled` changed with
/// sounds playing, the next play closes the stream instead and ends them.
/// Always returns `Ok`.
#[tauri::command(async)]
pub fn set_asio_channel_map(
    enabled: bool,
    out_left: u16,
    out_right: u16,
    in_left: u16,
    in_right: u16,
) -> Result<(), String> {
    super::channel_map::configure(enabled, out_left, out_right, in_left, in_right);
    let _ = send_msg(AudioMsg::ApplyChannelMap);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        close_stream, ensure_stream, look_at_stream, prewarm_allowed, release_unusable_stream,
        resolve_play_format, sign_of_life, stream_answers, stream_format_for, stream_matches,
        stream_steady, stream_usable, take_lost_stream, watch_stream, StreamIdent,
    };
    use crate::audio::health::{Sign, StreamHealth};
    use rodio::cpal::{Error, ErrorKind};
    use rodio::{ChannelCount, Player, SampleRate};
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    fn ident(device: &str, host: Option<&str>, mapped: bool) -> StreamIdent {
        StreamIdent {
            device_name: device.to_owned(),
            host_name: host.map(str::to_owned),
            mapped,
            rate: SampleRate::new(48_000).unwrap(),
            channels: ChannelCount::new(2).unwrap(),
        }
    }

    #[test]
    fn stream_matches_follows_device_host_and_channel_map() {
        let open = ident("Speakers", Some("Wasapi"), false);
        // (requested device, requested host, requested map, expected)
        let cases = [
            ("Speakers", Some("Wasapi"), false, true),
            // The sentinel means "whatever is open on this host".
            ("default", Some("Wasapi"), false, true),
            ("", Some("Wasapi"), false, true),
            ("Headphones", Some("Wasapi"), false, false),
            ("Speakers", Some("ASIO"), false, false),
            ("Speakers", None, false, false),
            ("default", Some("ASIO"), false, false),
            ("Speakers", Some("Wasapi"), true, false),
        ];
        for (device, host, mapped, expected) in cases {
            assert_eq!(
                stream_matches(&open, device, host, mapped),
                expected,
                "device={device:?} host={host:?} mapped={mapped}"
            );
        }
    }

    #[test]
    fn stream_matches_treats_missing_host_as_its_own_host() {
        let open = ident("Speakers", None, true);
        assert!(stream_matches(&open, "default", None, true));
        assert!(!stream_matches(&open, "default", Some("Wasapi"), true));
    }

    /// Opens the real default output device (silently, nothing is queued).
    /// Needs audio hardware, so it only runs with `RUN_SLOW_TESTS` set, like
    /// the device listing test in `devices.rs`.
    #[test]
    fn open_stream_publishes_the_format_a_play_resolves_to() {
        if std::env::var("RUN_SLOW_TESTS").is_err() {
            return;
        }
        let mut stream = None;
        if let Err(e) = ensure_stream(&mut stream, "default", None) {
            eprintln!("skip: no usable output device ({e})");
            return;
        }
        let opened = stream.as_ref().map(|s| s.ident.clone()).unwrap();
        let format = Some((opened.rate, opened.channels));
        assert_eq!(stream_format_for("default", None), format);
        assert_eq!(stream_format_for(&opened.device_name, None), format);
        assert_eq!(stream_format_for("default", Some("ASIO")), None);

        // A play on this device takes its format from the stream, without
        // asking the device again.
        let (rate, _, from_stream) = resolve_play_format("default", None).unwrap();
        assert!(from_stream);
        assert_eq!(rate, opened.rate);

        // Asking again for the same device keeps the stream.
        ensure_stream(&mut stream, "default", None).unwrap();
        assert_eq!(stream.as_ref().map(|s| s.ident.clone()), Some(opened));

        close_stream(&mut stream);
        assert_eq!(stream_format_for("default", None), None);
    }

    /// A stream whose device reported that it is gone is closed, withdrawn as
    /// a source of the decode format, and not handed to the next play. Opens
    /// the real default device, hence `RUN_SLOW_TESTS`.
    #[test]
    fn a_stream_whose_device_went_away_is_closed_and_reopened() {
        if std::env::var("RUN_SLOW_TESTS").is_err() {
            return;
        }
        let mut stream = None;
        if let Err(e) = ensure_stream(&mut stream, "default", None) {
            eprintln!("skip: no usable output device ({e})");
            return;
        }
        assert_eq!(take_lost_stream(&mut stream), None);
        assert!(stream.is_some());
        assert!(stream_steady(stream.as_ref().unwrap()));

        // The device takes samples although nothing plays, so the audio
        // thread, which looks every 50 ms, finds a stream it can wait on.
        let answers = (0..40).any(|_| {
            std::thread::sleep(Duration::from_millis(50));
            stream_answers(stream.as_mut().unwrap(), Instant::now())
        });
        assert!(answers, "an open stream with no pulse");

        // A glitch is not the end of the stream.
        let health = Arc::clone(&stream.as_ref().unwrap().health);
        health.report(&ErrorKind::Xrun.into());
        assert_eq!(take_lost_stream(&mut stream), None);
        assert!(stream_steady(stream.as_ref().unwrap()));

        // What the device callback does when the device is unplugged. A play
        // that comes before anyone looked gets a new stream, not the dead one.
        health.report(&Error::with_message(
            ErrorKind::DeviceNotAvailable,
            "unplugged",
        ));
        ensure_stream(&mut stream, "default", None).unwrap();
        let reopened = Arc::clone(&stream.as_ref().unwrap().health);
        assert!(!Arc::ptr_eq(&health, &reopened));
        assert_eq!(take_lost_stream(&mut stream), None);

        // Asked to be opened anew (Windows: the default device changed). It
        // stays while sounds play on it and is replaced once nothing does.
        reopened.report(&Error::with_message(
            ErrorKind::StreamInvalidated,
            "default changed",
        ));
        assert_eq!(take_lost_stream(&mut stream), None);
        assert!(!release_unusable_stream(
            &mut stream,
            "default",
            None,
            false
        ));
        assert!(stream.is_some());
        assert!(
            !stream_steady(stream.as_ref().unwrap()),
            "no waiting on this stream"
        );
        assert!(!stream_answers(stream.as_mut().unwrap(), Instant::now()));
        // Nothing plays, so there is nothing to go by: the watch keeps
        // looking and does not give the stream up.
        watch_stream(&mut stream, &[]);
        watch_stream(&mut stream, &[]);
        assert_eq!(take_lost_stream(&mut stream), None);
        ensure_stream(&mut stream, "default", None).unwrap();
        let again = Arc::clone(&stream.as_ref().unwrap().health);
        assert!(!Arc::ptr_eq(&reopened, &again));

        again.report(&Error::with_message(
            ErrorKind::DeviceNotAvailable,
            "switched off",
        ));
        let name = stream.as_ref().unwrap().ident.device_name.clone();
        let (device, detail) = take_lost_stream(&mut stream).expect("the stream is gone");
        assert_eq!(device, name);
        assert!(detail.contains("switched off"), "{detail}");
        assert!(stream.is_none());
        assert_eq!(stream_format_for("default", None), None);
    }

    fn at(path: &str, ms: u64) -> (String, Duration) {
        (path.to_string(), Duration::from_millis(ms))
    }

    /// The device reported an error that says nothing either way, and the
    /// sound that plays stands still from then on: the stream is gone, and
    /// the audio thread has to find that out by itself.
    #[test]
    fn a_stream_whose_sounds_stand_still_after_an_error_is_declared_lost() {
        let start = Instant::now();
        let health = StreamHealth::default();
        let mut watch = None;

        // No error, no watch, and nobody is asked where the sounds stand.
        look_at_stream(&mut watch, &health, || panic!("nothing to settle"), start);
        assert!(watch.is_none());

        health.report(&Error::with_message(ErrorKind::BackendError, "0x88890004"));
        for tick in 0..=20u64 {
            let now = start + Duration::from_millis(tick * 50);
            look_at_stream(&mut watch, &health, || vec![at("a", 400)], now);
        }
        let reason = health.lost().expect("nothing moved for a second");
        assert!(reason.contains("0x88890004"), "{reason}");
        assert!(watch.is_none());
    }

    #[test]
    fn a_stream_whose_sounds_go_on_after_an_error_is_kept() {
        let start = Instant::now();
        let health = StreamHealth::default();
        let mut watch = None;
        health.report(&ErrorKind::StreamInvalidated.into());
        for tick in 0..=40u64 {
            let now = start + Duration::from_millis(tick * 50);
            look_at_stream(&mut watch, &health, || vec![at("a", 400 + tick * 50)], now);
        }
        assert_eq!(health.lost(), None);
        assert!(watch.is_none(), "settled: it plays");
        assert!(
            health.outdated(),
            "and is still to be reopened once nothing plays"
        );
    }

    /// With everything paused, or nothing playing, there is nothing to go by.
    #[test]
    fn a_stream_with_nothing_moving_on_purpose_is_not_given_up() {
        let start = Instant::now();
        let health = StreamHealth::default();
        let mut watch = None;
        health.report(&ErrorKind::BackendError.into());
        for tick in 0..=100u64 {
            look_at_stream(
                &mut watch,
                &health,
                Vec::new,
                start + Duration::from_millis(tick * 50),
            );
        }
        assert_eq!(health.lost(), None);
        assert!(watch.is_some(), "still to be settled by the next sound");
    }

    /// A host that repeats its error on every turn, with the device dead.
    #[test]
    fn an_error_that_keeps_coming_does_not_hide_a_dead_stream() {
        let start = Instant::now();
        let health = StreamHealth::default();
        let mut watch = None;
        for tick in 0..=20u64 {
            health.report(&ErrorKind::BackendError.into());
            let now = start + Duration::from_millis(tick * 50);
            look_at_stream(&mut watch, &health, || vec![at("a", 400)], now);
        }
        assert!(health.lost().is_some());
    }

    #[test]
    fn a_stream_takes_the_next_play_unless_it_is_gone_or_due_to_be_reopened() {
        // serves the device, lost, outdated, idle
        assert!(stream_usable(true, false, false, true));
        assert!(stream_usable(true, false, false, false));
        assert!(
            !stream_usable(false, false, false, false),
            "opened for another device"
        );
        assert!(!stream_usable(true, true, false, false), "gone");
        // Sounds play on it: cutting them off is worse than playing one more
        // on the device they are on.
        assert!(stream_usable(true, false, true, false));
        assert!(!stream_usable(true, false, true, true));
    }

    #[test]
    fn playing_sounds_that_advance_show_the_stream_is_alive() {
        // Nothing plays, or everything is paused: nothing to go by.
        assert_eq!(sign_of_life(&[at("a", 100)], &[]), Sign::Unknown);
        assert_eq!(sign_of_life(&[at("a", 100)], &[at("a", 100)]), Sign::Still);
        assert_eq!(sign_of_life(&[at("a", 100)], &[at("a", 150)]), Sign::Moved);
        // One of several is enough.
        assert_eq!(
            sign_of_life(&[at("a", 100), at("b", 0)], &[at("a", 100), at("b", 5)]),
            Sign::Moved
        );
        // A sound started since the last look counts from its start.
        assert_eq!(sign_of_life(&[], &[at("new", 0)]), Sign::Still);
        assert_eq!(sign_of_life(&[], &[at("new", 20)]), Sign::Moved);
        // Jumping back (a loop that started over, a seek) is no sign of life.
        assert_eq!(sign_of_life(&[at("a", 900)], &[at("a", 0)]), Sign::Still);
    }

    /// End to end through the real output device: decoder, mixer, device
    /// callback. The file is digital silence, so the run is inaudible. Needs
    /// audio hardware, hence `RUN_SLOW_TESTS`.
    #[test]
    fn a_decoded_file_plays_to_its_end_on_the_default_device() {
        if std::env::var("RUN_SLOW_TESTS").is_err() {
            return;
        }
        let mut stream = None;
        if let Err(e) = ensure_stream(&mut stream, "default", None) {
            eprintln!("skip: no usable output device ({e})");
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("silence.wav");
        crate::audio::decode::test_support::write_wav(&path, 44_100, 2, 8_820, |_, _| 0.0);
        let decoder = crate::audio::decode::open_decoder(&path.to_string_lossy()).unwrap();

        let player = Player::connect_new(stream.as_ref().unwrap().device_sink.mixer());
        player.append(decoder);
        // 0.2 s of audio; a device that never pulls samples would hang here.
        let deadline = Instant::now() + Duration::from_secs(5);
        while !player.empty() && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(
            player.empty(),
            "the output device never consumed the queued audio"
        );

        drop(player);
        close_stream(&mut stream);
    }

    #[test]
    fn prewarm_allowed_only_for_shared_hosts() {
        let cases = [
            ("windows", Some("Wasapi"), true),
            ("windows", None, true),
            ("windows", Some("ASIO"), false),
            ("macos", None, true),
            ("linux", Some("PipeWire"), true),
            ("linux", Some("pulseaudio"), true),
            ("linux", Some("Alsa"), false),
            ("linux", Some("Jack"), false),
            // Unknown host on Linux may resolve to raw ALSA.
            ("linux", None, false),
            ("freebsd", None, false),
        ];
        for (os, host, expected) in cases {
            assert_eq!(prewarm_allowed(os, host), expected, "os={os} host={host:?}");
        }
    }
}
