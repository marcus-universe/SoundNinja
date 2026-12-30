//! Whisper through whisper.cpp: one model for all languages. It always
//! computes half a minute, however little was said.

use super::engine::RATE;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

/// The model gives nothing for less than a second of audio.
const LEAST_SAMPLES: usize = RATE as usize * 5 / 4;
/// Characters of hints. The model looks at the last 224 tokens of what it is
/// given; more would push out the ones that matter.
const HINT_CHARS: usize = 400;

pub(super) fn load(bytes: &[u8]) -> Result<WhisperContext, String> {
    // Sends the engine's messages nowhere instead of to stderr.
    whisper_rs::install_logging_hooks();
    WhisperContext::new_from_buffer_with_params(bytes, WhisperContextParameters::default())
        .map_err(|e| format!("The speech model could not be loaded: {e}"))
}

pub(super) fn transcribe(
    model: &WhisperContext,
    mut pcm: Vec<f32>,
    language: &str,
    hints: &[String],
) -> Result<String, String> {
    if pcm.len() < LEAST_SAMPLES {
        pcm.resize(LEAST_SAMPLES, 0.0);
    }

    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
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
    Ok(text)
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
    use super::prompt;

    #[test]
    fn hints_are_joined_up_to_a_limit() {
        let hints: Vec<String> = ["Air Horn", " ", "Drum\0Roll"].map(String::from).into();
        assert_eq!(prompt(&hints), "Air Horn, Drum Roll");
        assert_eq!(prompt(&[]), "");
        let many = vec!["Vine Boom".to_string(); 500];
        assert!(prompt(&many).len() <= 2 * 400);
        assert!(prompt(&many).ends_with("Vine Boom"));
    }
}
