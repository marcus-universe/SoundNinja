//! What an open device stream reports about itself while it runs.
//!
//! cpal hands stream errors to a callback on one of its own threads, possibly
//! the one that delivers audio. Playback and recording both need the same
//! answer from it: is this a glitch, or is the stream gone? A stream that is
//! gone gives no further sign of it. Its callbacks just stop, so sounds queued
//! on it would never end and a recording would silently stay empty.
//!
//! The kind of an error does not always tell. The same kind ends the stream
//! on one host and is only a notice on another, so for those the owner of the
//! stream is asked to look whether sound still moves through it ([`Probe`]).

use rodio::cpal::{Error, ErrorKind};
use rodio::source::SeekError;
use rodio::{ChannelCount, Sample, SampleRate, Source};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// What an error says about the stream it came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Verdict {
    /// A glitch or a notice (buffer underrun, a default device the host
    /// rerouted for us). The stream runs on.
    Running,
    /// Gone for certain: unplugged, disabled, the sound server went away.
    Lost,
    /// The stream should be opened anew, and may or may not still carry
    /// sound. WASAPI says this when the default device changed and keeps
    /// playing on the old one; other hosts say it when the stream has ended.
    Outdated,
    /// Says nothing either way. On WASAPI nearly every other error means the
    /// stream thread has ended, but so is a refused priority raise reported,
    /// which is harmless; on ALSA the stream carries on after most of them.
    Doubtful,
}

pub(super) fn judge(kind: ErrorKind) -> Verdict {
    match kind {
        ErrorKind::Xrun | ErrorKind::RealtimeDenied | ErrorKind::DeviceChanged => Verdict::Running,
        ErrorKind::DeviceNotAvailable | ErrorKind::HostUnavailable => Verdict::Lost,
        ErrorKind::StreamInvalidated => Verdict::Outdated,
        _ => Verdict::Doubtful,
    }
}

/// Shared between a stream's error callback and the thread that owns the
/// stream, which looks at it from time to time.
#[derive(Default)]
pub(super) struct StreamHealth {
    lost: AtomicBool,
    outdated: AtomicBool,
    /// An error came in that may have ended the stream. Taken by the owner,
    /// who then finds out.
    doubt: AtomicBool,
    /// What the device said last, until the stream counts as lost; from then
    /// on what it said when it was lost.
    reason: Mutex<Option<String>>,
}

impl StreamHealth {
    /// The stream's error callback.
    ///
    /// This can run on the thread that delivers audio, where a lock, an
    /// allocation or a print costs sound. A buffer underrun can come many
    /// times a second and is not reported at all. Of the errors that raise a
    /// doubt, only the first since the owner last looked is taken down: a
    /// host that repeats its complaint with every buffer pays for it once.
    pub(super) fn report(&self, err: &Error) {
        match judge(err.kind()) {
            Verdict::Running => {
                if err.kind() != ErrorKind::Xrun {
                    eprintln!("audio stream: {err}");
                }
            }
            Verdict::Lost => {
                if !self.lost.load(Ordering::Acquire) {
                    self.remember(err);
                    self.lost.store(true, Ordering::Release);
                }
            }
            Verdict::Outdated => {
                let first = !self.outdated.swap(true, Ordering::AcqRel);
                self.doubt.store(true, Ordering::Release);
                if first {
                    self.note(err);
                }
            }
            Verdict::Doubtful => {
                if !self.doubt.swap(true, Ordering::AcqRel) {
                    self.note(err);
                }
            }
        }
    }

    fn remember(&self, err: &Error) {
        *self.reason.lock().unwrap_or_else(|e| e.into_inner()) = Some(err.to_string());
    }

    /// Takes down an error that did not end the stream for certain. Once the
    /// stream counts as lost, what it said then is kept.
    fn note(&self, err: &Error) {
        if !self.lost.load(Ordering::Acquire) {
            self.remember(err);
        }
        eprintln!("audio stream: {err}");
    }

    /// What the device said when the stream ended; `None` while it runs.
    pub(super) fn lost(&self) -> Option<String> {
        if !self.lost.load(Ordering::Acquire) {
            return None;
        }
        let reason = self.reason.lock().unwrap_or_else(|e| e.into_inner());
        Some(reason.clone().unwrap_or_default())
    }

    /// Whether the stream asked to be opened anew. It may still be playing;
    /// the time to do it is when nothing plays.
    pub(super) fn outdated(&self) -> bool {
        self.outdated.load(Ordering::Acquire)
    }

    /// Whether an error came in, since this was last asked, that may have
    /// ended the stream.
    pub(super) fn take_doubt(&self) -> bool {
        self.doubt.swap(false, Ordering::AcqRel)
    }

    /// The owner looked and no sound moves through the stream any more.
    pub(super) fn declare_lost(&self) {
        self.lost.store(true, Ordering::Release);
    }

    /// Nothing has been reported that puts the stream in question. Only then
    /// may a caller wait for the device to answer: a stream that has ended
    /// never does.
    pub(super) fn steady(&self) -> bool {
        !self.lost.load(Ordering::Acquire)
            && !self.outdated.load(Ordering::Acquire)
            && !self.doubt.load(Ordering::Acquire)
    }
}

/// How long a stream in doubt may show no sign of life before it counts as
/// gone. Far longer than any device buffer, short enough that a sound nobody
/// hears is not left lit for long.
const PROBE_PATIENCE: Duration = Duration::from_millis(750);

/// What one look at a stream in doubt showed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Sign {
    /// Sound went through it since the last look.
    Moved,
    /// Sound should have gone through it and did not.
    Still,
    /// Nothing to go by: nothing plays, or silence is all there is to record.
    Unknown,
}

/// Finds out whether a stream that reported a doubtful error still carries
/// sound, from looks taken by its owner.
pub(super) struct Probe {
    still_since: Instant,
}

impl Probe {
    pub(super) fn start(now: Instant) -> Self {
        Self { still_since: now }
    }

    /// `Some(true)`: the stream is alive. `Some(false)`: it is gone. `None`:
    /// look again.
    ///
    /// `fresh_doubt`: another doubtful error came in since the last look.
    /// Sound that moved may then have moved before that error, so it proves
    /// nothing. Stillness goes on counting: a host that repeats its error
    /// with every turn would otherwise never be found out.
    pub(super) fn look(&mut self, now: Instant, sign: Sign, fresh_doubt: bool) -> Option<bool> {
        let sign = if fresh_doubt && sign == Sign::Moved {
            Sign::Unknown
        } else {
            sign
        };
        match sign {
            Sign::Moved => Some(true),
            Sign::Unknown => {
                // Time without anything to go by does not count against it.
                self.still_since = now;
                None
            }
            Sign::Still => {
                (now.saturating_duration_since(self.still_since) >= PROBE_PATIENCE).then_some(false)
            }
        }
    }
}

/// How many samples the device takes between two beats of a [`Heartbeat`].
const BEAT_EVERY: u32 = 256;

/// How long after its last beat a stream still counts as running. More than
/// the largest buffer a sound server asks for at once (8192 frames, under
/// 190 ms) and two looks of the audio thread, and no longer than that needs:
/// every moment added here is a moment in which a stream that died without a
/// word is still trusted. A device with a longer buffer than that loses its
/// pulse between two of them, which costs nothing but the quick way to seek.
const PULSE_WINDOW: Duration = Duration::from_millis(300);

/// An endless, silent source in the mixer of an output stream. The device
/// takes its samples along with everything else, and it counts them. That is
/// the one sign of a running stream that is there whether or not a sound
/// plays, and it needs no error to have been reported first: some hosts end
/// a stream without reporting anything.
pub(super) struct Heartbeat {
    beats: Arc<AtomicU64>,
    taken: u32,
    channels: ChannelCount,
    sample_rate: SampleRate,
}

impl Iterator for Heartbeat {
    type Item = Sample;

    fn next(&mut self) -> Option<Sample> {
        self.taken += 1;
        if self.taken == BEAT_EVERY {
            self.taken = 0;
            self.beats.fetch_add(1, Ordering::Relaxed);
        }
        Some(0.0)
    }
}

impl Source for Heartbeat {
    fn current_span_len(&self) -> Option<usize> {
        None
    }

    fn channels(&self) -> ChannelCount {
        self.channels
    }

    fn sample_rate(&self) -> SampleRate {
        self.sample_rate
    }

    fn total_duration(&self) -> Option<Duration> {
        None
    }

    fn try_seek(&mut self, _: Duration) -> Result<(), SeekError> {
        Ok(())
    }
}

/// The owner's side of a [`Heartbeat`]: whether the device took samples a
/// moment ago.
pub(super) struct Pulse {
    beats: Arc<AtomicU64>,
    seen: u64,
    felt_at: Option<Instant>,
    moved_at: Option<Instant>,
}

impl Pulse {
    /// A pulse and the source to put into the mixer of the stream, in the
    /// format of that stream so that the mixer has nothing to convert.
    pub(super) fn new(channels: ChannelCount, sample_rate: SampleRate) -> (Self, Heartbeat) {
        let beats = Arc::new(AtomicU64::new(0));
        let heartbeat = Heartbeat {
            beats: Arc::clone(&beats),
            taken: 0,
            channels,
            sample_rate,
        };
        (
            Self {
                beats,
                seen: 0,
                felt_at: None,
                moved_at: None,
            },
            heartbeat,
        )
    }

    /// Takes the pulse. To be called often: only a beat that came between two
    /// looks close to each other says when the stream last ran. After a long
    /// gap (this thread was busy opening a device) the beats seen may all be
    /// from the start of the gap, and count for nothing.
    ///
    /// That follows from how a beat is dated. One found now came at some
    /// time since the look before, and may have been the last. So it is
    /// dated to that look, the earliest it can have come: dated to now, a
    /// stream that died right after the look before would be trusted for
    /// nearly twice the window.
    pub(super) fn feel(&mut self, now: Instant) {
        let beats = self.beats.load(Ordering::Relaxed);
        if beats != self.seen {
            self.moved_at = self.felt_at;
        }
        self.seen = beats;
        self.felt_at = Some(now);
    }

    /// Whether the device took samples within the last moments, as far as
    /// [`Pulse::feel`] has seen.
    pub(super) fn beating(&self, now: Instant) -> bool {
        self.moved_at
            .is_some_and(|at| now.saturating_duration_since(at) <= PULSE_WINDOW)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_kind_of_error_is_judged_for_what_it_says_about_the_stream() {
        for kind in [
            ErrorKind::Xrun,
            ErrorKind::RealtimeDenied,
            ErrorKind::DeviceChanged,
        ] {
            assert_eq!(judge(kind), Verdict::Running, "{kind:?}");
        }
        for kind in [ErrorKind::DeviceNotAvailable, ErrorKind::HostUnavailable] {
            assert_eq!(judge(kind), Verdict::Lost, "{kind:?}");
        }
        assert_eq!(judge(ErrorKind::StreamInvalidated), Verdict::Outdated);
        for kind in [
            ErrorKind::BackendError,
            ErrorKind::DeviceBusy,
            ErrorKind::Other,
        ] {
            assert_eq!(judge(kind), Verdict::Doubtful, "{kind:?}");
        }
    }

    #[test]
    fn a_glitch_leaves_the_stream_running() {
        let health = StreamHealth::default();
        health.report(&ErrorKind::Xrun.into());
        health.report(&ErrorKind::RealtimeDenied.into());
        health.report(&ErrorKind::DeviceChanged.into());
        assert_eq!(health.lost(), None);
        assert!(!health.outdated());
        assert!(!health.take_doubt());
    }

    #[test]
    fn the_error_that_ended_the_stream_is_the_reason_kept() {
        let health = StreamHealth::default();
        health.report(&Error::with_message(ErrorKind::BackendError, "earlier"));
        health.report(&Error::with_message(
            ErrorKind::DeviceNotAvailable,
            "unplugged",
        ));
        health.report(&Error::with_message(ErrorKind::StreamInvalidated, "later"));
        let reason = health.lost().expect("the stream is gone");
        assert!(reason.contains("unplugged"), "{reason}");
    }

    /// Windows reports a changed default device this way and keeps playing on
    /// the old one. Ending the sounds for that would stop a show because
    /// someone plugged in a headset.
    #[test]
    fn a_stream_that_asks_to_be_reopened_is_not_lost() {
        let health = StreamHealth::default();
        health.report(&ErrorKind::StreamInvalidated.into());
        assert_eq!(health.lost(), None);
        assert!(health.outdated());
        assert!(
            health.take_doubt(),
            "whether it still plays has to be looked at"
        );
        assert!(!health.take_doubt(), "asked once per error");
        assert!(health.outdated(), "still to be reopened when nothing plays");
    }

    #[test]
    fn an_error_that_says_nothing_either_way_raises_a_doubt_only() {
        let health = StreamHealth::default();
        health.report(&Error::with_message(ErrorKind::BackendError, "0x88890004"));
        assert_eq!(health.lost(), None);
        assert!(!health.outdated());
        assert!(health.take_doubt());

        // The owner looked and found it dead.
        health.declare_lost();
        let reason = health.lost().expect("declared lost");
        assert!(reason.contains("0x88890004"), "{reason}");
    }

    /// The callback may be on the audio thread. A host that repeats an error
    /// with every buffer has it taken down once per look of the owner, not
    /// once per buffer.
    #[test]
    fn a_repeated_error_is_taken_down_once_until_the_owner_looked() {
        let health = StreamHealth::default();
        health.report(&Error::with_message(ErrorKind::BackendError, "first"));
        health.report(&Error::with_message(ErrorKind::BackendError, "second"));
        health.declare_lost();
        let reason = health.lost().unwrap();
        assert!(reason.contains("first"), "{reason}");

        let health = StreamHealth::default();
        health.report(&Error::with_message(ErrorKind::BackendError, "first"));
        assert!(health.take_doubt());
        health.report(&Error::with_message(ErrorKind::BackendError, "second"));
        health.declare_lost();
        let reason = health.lost().unwrap();
        assert!(reason.contains("second"), "{reason}");
    }

    #[test]
    fn a_stream_is_steady_until_anything_puts_it_in_question() {
        let health = StreamHealth::default();
        health.report(&ErrorKind::Xrun.into());
        assert!(health.steady());
        health.report(&ErrorKind::BackendError.into());
        assert!(!health.steady());
        // Looked at and found alive.
        assert!(health.take_doubt());
        assert!(health.steady());

        health.report(&ErrorKind::StreamInvalidated.into());
        health.take_doubt();
        assert!(!health.steady(), "still due to be reopened");

        let health = StreamHealth::default();
        health.report(&ErrorKind::DeviceNotAvailable.into());
        assert!(!health.steady());
    }

    #[test]
    fn a_stream_in_doubt_is_alive_as_soon_as_sound_moves() {
        let start = Instant::now();
        let mut probe = Probe::start(start);
        assert_eq!(
            probe.look(start + Duration::from_millis(50), Sign::Still, false),
            None
        );
        assert_eq!(
            probe.look(start + Duration::from_millis(100), Sign::Moved, false),
            Some(true)
        );
    }

    /// ALSA reports the same error again on every turn of its loop, with the
    /// device dead or alive.
    #[test]
    fn an_error_that_keeps_coming_neither_hides_a_dead_stream_nor_ends_a_live_one() {
        let start = Instant::now();
        let at = |ms: u64| start + Duration::from_millis(ms);

        // Dead: nothing moves, and the error keeps coming.
        let mut probe = Probe::start(start);
        let mut verdict = None;
        for tick in 1..=20 {
            verdict = verdict.or(probe.look(at(tick * 50), Sign::Still, true));
        }
        assert_eq!(verdict, Some(false));

        // Alive: sound moves all the time. It is not proof while the error
        // keeps coming, and it is certainly no reason to give the stream up.
        let mut probe = Probe::start(start);
        for tick in 1..=200 {
            assert_eq!(probe.look(at(tick * 50), Sign::Moved, true), None);
        }
        // The error stopped coming: now it is.
        assert_eq!(probe.look(at(201 * 50), Sign::Moved, false), Some(true));
    }

    /// The error that ended the stream may come after sound still moved.
    #[test]
    fn sound_that_moved_before_the_latest_error_does_not_prove_the_stream_alive() {
        let start = Instant::now();
        let mut probe = Probe::start(start);
        let later = start + Duration::from_millis(50);
        assert_eq!(probe.look(later, Sign::Moved, true), None);
        assert_eq!(
            probe.look(later + PROBE_PATIENCE, Sign::Still, false),
            Some(false)
        );
    }

    #[test]
    fn a_stream_in_doubt_is_gone_when_nothing_moves_for_long_enough() {
        let start = Instant::now();
        let mut probe = Probe::start(start);
        let nearly = start + PROBE_PATIENCE - Duration::from_millis(1);
        assert_eq!(probe.look(nearly, Sign::Still, false), None);
        assert_eq!(
            probe.look(start + PROBE_PATIENCE, Sign::Still, false),
            Some(false)
        );
    }

    /// Nothing playing, or everything paused, is no evidence that the stream
    /// is dead, however long it lasts.
    #[test]
    fn time_with_nothing_to_go_by_does_not_count_against_a_stream() {
        let start = Instant::now();
        let mut probe = Probe::start(start);
        let later = start + PROBE_PATIENCE * 10;
        assert_eq!(probe.look(later, Sign::Unknown, false), None);
        assert_eq!(
            probe.look(later + Duration::from_millis(50), Sign::Still, false),
            None
        );
        assert_eq!(
            probe.look(later + PROBE_PATIENCE, Sign::Still, false),
            Some(false)
        );
    }

    fn stereo_pulse() -> (Pulse, Heartbeat) {
        Pulse::new(
            ChannelCount::new(2).unwrap(),
            SampleRate::new(48_000).unwrap(),
        )
    }

    /// What the device does when it fills a buffer of `samples`.
    fn take(heartbeat: &mut Heartbeat, samples: usize) {
        assert!(
            heartbeat.by_ref().take(samples).all(|sample| sample == 0.0),
            "the heartbeat is silent"
        );
    }

    #[test]
    fn a_stream_that_takes_samples_has_a_pulse() {
        let start = Instant::now();
        let (mut pulse, mut heartbeat) = stereo_pulse();
        assert!(
            !pulse.beating(start),
            "nothing is known about a stream just opened"
        );
        pulse.feel(start);
        assert!(!pulse.beating(start));

        for turn in 1..=10u64 {
            take(&mut heartbeat, 4_800);
            let now = start + Duration::from_millis(turn * 50);
            pulse.feel(now);
            assert!(pulse.beating(now), "turn {turn}");
        }
    }

    /// The device stopped taking samples and reported nothing. The pulse is
    /// gone a moment later, however often it is taken.
    #[test]
    fn a_stream_that_stopped_without_a_word_has_no_pulse() {
        let start = Instant::now();
        let (mut pulse, mut heartbeat) = stereo_pulse();
        pulse.feel(start);
        take(&mut heartbeat, 4_800);
        let last = start + Duration::from_millis(50);
        pulse.feel(last);
        assert!(pulse.beating(last));

        let mut now = last;
        while now < last + PULSE_WINDOW {
            now += Duration::from_millis(50);
            pulse.feel(now);
        }
        // The beat came between the first two looks, so it is as old as the
        // first of them.
        assert!(
            pulse.beating(start + PULSE_WINDOW),
            "still within the window"
        );
        assert!(!pulse.beating(start + PULSE_WINDOW + Duration::from_millis(1)));
        assert!(!pulse.beating(now));
        pulse.feel(now + Duration::from_secs(5));
        assert!(!pulse.beating(now + Duration::from_secs(5)));
    }

    /// The device takes samples once, right after a look, and ends. The next
    /// look comes late, just inside the window. The beat it finds is as old
    /// as the look before, and the stream is not trusted for a second window
    /// on top of the first.
    #[test]
    fn a_beat_is_as_old_as_the_look_before_the_one_that_found_it() {
        let start = Instant::now();
        let (mut pulse, mut heartbeat) = stereo_pulse();
        pulse.feel(start);
        take(&mut heartbeat, 4_800);
        let late = start + PULSE_WINDOW - Duration::from_millis(1);
        pulse.feel(late);
        assert!(pulse.beating(late));
        assert!(pulse.beating(start + PULSE_WINDOW));
        assert!(!pulse.beating(start + PULSE_WINDOW + Duration::from_millis(1)));
        assert!(!pulse.beating(late + PULSE_WINDOW));
    }

    /// Fewer samples than make a beat are no sign yet; the next ones are.
    #[test]
    fn a_beat_takes_a_few_samples() {
        let start = Instant::now();
        let (mut pulse, mut heartbeat) = stereo_pulse();
        pulse.feel(start);
        take(&mut heartbeat, BEAT_EVERY as usize - 1);
        pulse.feel(start + Duration::from_millis(10));
        assert!(!pulse.beating(start + Duration::from_millis(10)));
        take(&mut heartbeat, 1);
        pulse.feel(start + Duration::from_millis(20));
        assert!(pulse.beating(start + Duration::from_millis(20)));
    }

    /// The owner did not look for a while, and the stream ended somewhere in
    /// that time. The beats from before its end must not pass for a pulse.
    #[test]
    fn beats_found_after_a_long_gap_do_not_say_the_stream_runs_now() {
        let start = Instant::now();
        let (mut pulse, mut heartbeat) = stereo_pulse();
        pulse.feel(start);
        take(&mut heartbeat, 4_800);
        // The stream ends here. Two seconds pass before the next look.
        let late = start + Duration::from_secs(2);
        pulse.feel(late);
        assert!(!pulse.beating(late));
        pulse.feel(late + Duration::from_millis(50));
        assert!(!pulse.beating(late + Duration::from_millis(50)));

        // Had it gone on running, the look after that would show it.
        take(&mut heartbeat, 4_800);
        pulse.feel(late + Duration::from_millis(100));
        assert!(pulse.beating(late + Duration::from_millis(100)));
    }
}
