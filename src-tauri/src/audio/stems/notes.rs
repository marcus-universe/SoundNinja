//! What was learned about this computer, for each model in a small file beside
//! it: how fast it computes, so that the next separation can tell from its
//! start how long it takes, and whether the graphics card can be trusted.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

use super::models::Model;

/// How long computing takes, in seconds.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Pace {
    /// For each second in a block.
    pub per_second: f64,
    /// Once, to get going.
    pub start: f64,
}

impl Pace {
    /// Good enough to move the progress bar during the very first block.
    pub fn supposed(model: Model, threads: usize) -> Self {
        let one_thread = match model {
            Model::Roformer => 24.0,
            Model::Demucs => 1.8,
        };
        Self {
            per_second: one_thread / threads.max(1) as f64,
            start: 0.0,
        }
    }

    /// For `blocks` with `seconds` of audio each.
    pub fn total(self, blocks: usize, seconds: f64) -> f64 {
        self.start + self.per_second * seconds * blocks as f64
    }

    /// A file that was tampered with must not end up as "NaN seconds left".
    fn is_sane(self) -> bool {
        (1e-5..1e4).contains(&self.per_second) && (0.0..1e4).contains(&self.start)
    }
}

/// What came out when the graphics card was tried.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Verdict {
    /// Computes the same as the processor.
    Right,
    /// Computes something else.
    Wrong,
    /// Gave an error: too little memory, or something it cannot do.
    Failed,
    /// Was stopped because the processor is faster by far.
    Slow,
    /// Took the app down with it.
    Crashed,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Notes {
    /// The app and the card all about the card was found out with. Another
    /// one starts from the beginning.
    card_known_as: String,
    pub processor: Option<Pace>,
    /// Threads `processor` was measured with.
    threads: usize,
    pub card: Option<Pace>,
    verdict: Option<Verdict>,
    /// Runs on the card that began and did not come to an end, one way or
    /// the other.
    unfinished: u32,
}

/// So many runs in a row that did not end are no coincidence. One may be: the
/// user can have ended the app.
const CRASHES: u32 = 2;

impl Notes {
    fn file(model_path: &Path) -> PathBuf {
        model_path.with_file_name("notes.json")
    }

    /// The notes beside the model at `model_path`, for computing with
    /// `threads` and the card of this name.
    pub fn load(model_path: &Path, threads: usize, card: &str) -> Self {
        let mut notes: Self = std::fs::read(Self::file(model_path))
            .ok()
            .and_then(|json| serde_json::from_slice(&json).ok())
            .unwrap_or_default();
        notes.processor = notes.processor.filter(|pace| pace.is_sane());
        notes.card = notes.card.filter(|pace| pace.is_sane());
        if let Some(pace) = &mut notes.processor {
            // Not quite right, but nearer than what was measured with others.
            pace.per_second *= notes.threads.max(1) as f64 / threads.max(1) as f64;
        }
        notes.threads = threads;
        let known_as = format!("{} {card}", env!("CARGO_PKG_VERSION"));
        if notes.card_known_as != known_as {
            notes.forget_card();
            notes.card_known_as = known_as;
        }
        notes
    }

    /// A folder that cannot be written to is no reason to fail.
    pub fn save(&self, model_path: &Path) {
        if let Ok(json) = serde_json::to_vec_pretty(self) {
            let _ = std::fs::write(Self::file(model_path), json);
        }
    }

    pub fn forget_card(&mut self) {
        (self.card, self.verdict, self.unfinished) = (None, None, 0);
    }

    /// `None` as long as nobody knows.
    pub fn verdict(&self) -> Option<Verdict> {
        if self.unfinished >= CRASHES {
            return Some(Verdict::Crashed);
        }
        self.verdict
    }

    pub fn set_verdict(&mut self, verdict: Verdict) {
        self.verdict = Some(verdict);
    }

    /// To be saved before the card is used: when its driver ends the app,
    /// nothing can be noted any more.
    pub fn card_begins(&mut self) {
        self.unfinished += 1;
    }

    pub fn card_is_through(&mut self) {
        self.unfinished = 0;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PACE: Pace = Pace {
        per_second: 3.0,
        start: 1.0,
    };

    #[test]
    fn notes_are_kept_for_the_same_card() {
        let dir = tempfile::tempdir().unwrap();
        let model = dir.path().join("model.onnx");
        let mut notes = Notes::load(&model, 4, "Card 1");
        assert_eq!((notes.processor, notes.verdict()), (None, None));
        notes.processor = Some(PACE);
        notes.card = Some(PACE);
        notes.set_verdict(Verdict::Right);
        notes.save(&model);
        assert_eq!(Notes::load(&model, 4, "Card 1"), notes);

        let other = Notes::load(&model, 8, "Card 2");
        assert_eq!((other.card, other.verdict()), (None, None));
        // Twice the threads, half the time, or nearly.
        assert_eq!(other.processor.unwrap().per_second, 1.5);
        assert_eq!(PACE.total(2, 8.0), 49.0);
    }

    #[test]
    fn a_card_that_ends_the_app_twice_is_not_tried_again() {
        let dir = tempfile::tempdir().unwrap();
        let model = dir.path().join("model.onnx");
        for expected in [None, Some(Verdict::Crashed)] {
            let mut notes = Notes::load(&model, 4, "Card");
            notes.card_begins();
            notes.save(&model);
            assert_eq!(Notes::load(&model, 4, "Card").verdict(), expected);
        }
        // Coming to an end in between clears it, and so does the user.
        let mut notes = Notes::load(&model, 4, "Card");
        notes.card_is_through();
        assert_eq!(notes.verdict(), None);
        notes.set_verdict(Verdict::Wrong);
        notes.forget_card();
        assert_eq!(notes.verdict(), None);
    }

    #[test]
    fn a_broken_file_is_as_good_as_none() {
        let dir = tempfile::tempdir().unwrap();
        let model = dir.path().join("model.onnx");
        for broken in [
            "",
            "0.034",
            r#"{"processor":{"per_second":-1,"start":0}}"#,
            r#"{"processor":{"per_second":1e300,"start":0}}"#,
            r#"{"card":{"per_second":0,"start":0}}"#,
        ] {
            std::fs::write(Notes::file(&model), broken).unwrap();
            let notes = Notes::load(&model, 4, "Card");
            assert_eq!((notes.processor, notes.card), (None, None), "{broken}");
        }
        // Nowhere to write to: no error.
        Notes::default().save(Path::new("/nowhere/at/all/model.onnx"));
    }
}
