//! Whisper through whisper.cpp: one model for all languages. It was made for
//! half a minute at a time; for less it is told to look at less.

use super::engine::RATE;
use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use whisper_rs::{
    FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters, WhisperState,
};

/// The model gives nothing for less than a second of audio.
const LEAST_SAMPLES: usize = RATE as usize * 5 / 4;
/// Characters of hints. The model looks at the last 224 tokens of what it is
/// given; more would push out the ones that matter.
const HINT_CHARS: usize = 400;

/// Half a minute of audio, as the encoder counts: 50 steps a second.
const FULL_CONTEXT: usize = 1500;

pub(super) struct Whisper {
    /// The memory it computes in. Keeps the model alive.
    state: WhisperState,
    threads: usize,
}

impl Whisper {
    pub(super) fn load(bytes: &[u8], threads: usize) -> Result<Self, String> {
        // Sends the engine's messages nowhere instead of to stderr.
        whisper_rs::install_logging_hooks();
        let params = WhisperContextParameters::default();
        let state = WhisperContext::new_from_buffer_with_params(bytes, params)
            .and_then(|model| model.create_state())
            .map_err(|e| format!("The speech model could not be loaded: {e}"))?;
        Ok(Self { state, threads })
    }

    /// Ends early, with an error or half a text, once `stop` is set.
    pub(super) fn transcribe(
        &mut self,
        pcm: Vec<f32>,
        language: &str,
        hints: &[String],
        stop: &Arc<AtomicBool>,
    ) -> Result<String, String> {
        transcribe(&mut self.state, self.threads, pcm, language, hints, stop)
    }
}

/// Called by the engine while it computes: true ends it.
unsafe extern "C" fn stopped(stop: *mut c_void) -> bool {
    // SAFETY: `transcribe` hands over its flag, which outlives the run.
    unsafe { &*stop.cast::<AtomicBool>() }.load(Ordering::Relaxed)
}

fn transcribe(
    state: &mut WhisperState,
    threads: usize,
    mut pcm: Vec<f32>,
    language: &str,
    hints: &[String],
    stop: &Arc<AtomicBool>,
) -> Result<String, String> {
    if pcm.len() < LEAST_SAMPLES {
        pcm.resize(LEAST_SAMPLES, 0.0);
    }

    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    // A name the engine does not know makes it fail instead of guess.
    let known = whisper_rs::get_lang_id(language).is_some();
    params.set_language(Some(if known { language } else { "auto" }));
    params.set_n_threads(threads as _);
    params.set_audio_ctx(context_for(pcm.len()) as _);
    params.set_translate(false);
    // Trying again and again when unsure takes seconds and rarely helps.
    params.set_temperature_inc(0.0);
    params.set_max_tokens(most_tokens(pcm.len()) as _);
    params.set_no_context(true);
    params.set_no_timestamps(true);
    params.set_single_segment(true);
    params.set_suppress_nst(true);
    params.set_print_special(false);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    params.set_initial_prompt(&prompt(hints));

    // SAFETY: the flag is only read, and not after `full` has returned. The
    // safe variant of this mixes up the type of what it is given.
    unsafe {
        params.set_abort_callback_user_data(Arc::as_ptr(stop).cast_mut().cast());
        params.set_abort_callback(Some(stopped));
    }
    state.full(params, &pcm).map_err(|e| e.to_string())?;
    let text: String = state
        .as_iter()
        .filter_map(|segment| segment.to_str_lossy().ok().map(|text| text.into_owned()))
        .collect();
    Ok(without_echo(text))
}

/// More than anyone says in that time: the model has got stuck repeating itself.
fn most_tokens(samples: usize) -> usize {
    12 + samples * 10 / RATE as usize
}

/// How much the encoder looks at. Half the time is saved with half the
/// context; with less than that it begins to mishear.
fn context_for(samples: usize) -> usize {
    let needed = (samples * 50).div_ceil(RATE as usize);
    (needed + 128).clamp(768, FULL_CONTEXT)
}

/// With less context the model sometimes says a word over and over. Then once
/// is enough.
fn without_echo(text: String) -> String {
    let parts: Vec<String> = text
        .split([',', '.', '!', '?', '、', '。', '，'])
        .map(|part| part.trim().to_lowercase())
        .filter(|part| !part.is_empty())
        .collect();
    let stuck = parts.windows(3).any(|w| w[0] == w[1] && w[1] == w[2]);
    if !stuck {
        return text;
    }
    let first = text.trim_start_matches([',', '.', '!', '?', ' ']);
    first
        .split([',', '.', '!', '?', '、', '。', '，'])
        .next()
        .unwrap_or_default()
        .to_string()
}

/// The hints as the text that came before, which is how the model takes
/// them.
fn prompt(hints: &[String]) -> String {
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

#[cfg(test)]
mod tests {
    use super::{context_for, prompt, without_echo, FULL_CONTEXT};

    #[test]
    fn hints_are_joined_up_to_a_limit() {
        let hints: Vec<String> = ["Air Horn", " ", "Drum\0Roll"].map(String::from).into();
        assert_eq!(prompt(&hints), "Air Horn, Drum Roll");
        assert_eq!(prompt(&[]), "");
        let many = vec!["Vine Boom".to_string(); 500];
        assert!(prompt(&many).len() <= 2 * 400);
        assert!(prompt(&many).ends_with("Vine Boom"));
    }

    #[test]
    fn a_word_said_over_and_over_is_said_once() {
        let once = |text: &str| without_echo(text.to_string());
        assert_eq!(once(" Worry, worry, worry, worry"), "Worry");
        assert_eq!(once("拍手、拍手、拍手"), "拍手");
        assert_eq!(once("Knock, knock"), "Knock, knock");
        assert_eq!(once("Air horn."), "Air horn.");
        assert_eq!(once(""), "");
    }

    #[test]
    fn a_long_sentence_gets_all_the_context_it_needs() {
        assert_eq!(context_for(16_000), 768);
        assert_eq!(context_for(16_000 * 15), 878);
        assert_eq!(context_for(16_000 * 60), FULL_CONTEXT);
    }
}
