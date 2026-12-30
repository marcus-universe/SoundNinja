//! The speech models there are to choose from.
//!
//! None is part of the app. The user downloads one in the settings, into
//! `{app_data}/models/`. Whisper knows every language of the app. Moonshine
//! is many times faster, has a model for each language, and none for French.

use super::moonshine_files as files;
use crate::modelfile::ModelFile;
use std::path::{Path, PathBuf};

/// The size of a model, which is what the user picks.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Kind {
    Whisper,
    MoonshineTiny,
    MoonshineSmall,
}

pub(super) const KINDS: [Kind; 3] = [Kind::MoonshineSmall, Kind::MoonshineTiny, Kind::Whisper];

/// Whisper `base`, all languages, quantized: small enough to download on the
/// side, good enough for the few words of a search.
static WHISPER: [ModelFile; 1] = [ModelFile {
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base-q5_1.bin",
    bytes: 59_707_625,
    sha256: "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898",
}];

/// The part of a locale that names the language: `zh` of `zh-Hans`.
pub(super) fn language_of(locale: &str) -> &str {
    locale.split('-').next().unwrap_or("en")
}

impl Kind {
    /// The id the frontend and the settings know it by.
    pub(super) fn id(self) -> &'static str {
        match self {
            Self::Whisper => "whisper-base",
            Self::MoonshineTiny => "moonshine-tiny",
            Self::MoonshineSmall => "moonshine-small",
        }
    }

    pub(super) fn from_id(id: &str) -> Option<Self> {
        KINDS.into_iter().find(|kind| kind.id() == id)
    }

    pub(super) fn label(self) -> &'static str {
        match self {
            Self::Whisper => "Whisper Base",
            Self::MoonshineTiny => "Moonshine Tiny",
            Self::MoonshineSmall => "Moonshine Small",
        }
    }

    pub(super) fn page(self) -> &'static str {
        match self {
            Self::Whisper => "https://huggingface.co/ggerganov/whisper.cpp",
            _ => "https://github.com/moonshine-ai/moonshine",
        }
    }

    /// The files for a locale, none when the model does not know it.
    pub(super) fn files(self, locale: &str) -> &'static [ModelFile] {
        match (self, language_of(locale)) {
            (Self::Whisper, _) => &WHISPER,
            (Self::MoonshineTiny, "de") => &files::TINY_DE,
            (Self::MoonshineTiny, "en") => &files::TINY_EN,
            (Self::MoonshineTiny, "es") => &files::TINY_ES,
            (Self::MoonshineTiny, "ja") => &files::TINY_JA,
            (Self::MoonshineTiny, "zh") => &files::TINY_ZH,
            (Self::MoonshineSmall, "de") => &files::SMALL_DE,
            (Self::MoonshineSmall, "en") => &files::SMALL_EN,
            (Self::MoonshineSmall, "es") => &files::SMALL_ES,
            (Self::MoonshineSmall, "ja") => &files::SMALL_JA,
            _ => &[],
        }
    }

    /// The folder of the model inside `models`, with all its languages.
    pub(super) fn folder(self) -> PathBuf {
        match self {
            Self::Whisper => PathBuf::from("whisper"),
            Self::MoonshineTiny => Path::new("moonshine").join("tiny"),
            Self::MoonshineSmall => Path::new("moonshine").join("small"),
        }
    }

    /// The files for a locale with the paths they belong to below `models`.
    pub(super) fn installed(
        self,
        models: &Path,
        locale: &str,
    ) -> Vec<(&'static ModelFile, PathBuf)> {
        let mut dir = models.join(self.folder());
        if self != Self::Whisper {
            dir.push(language_of(locale));
        }
        self.files(locale)
            .iter()
            .map(|file| (file, dir.join(file.name())))
            .collect()
    }

    /// Whether the model is there, complete, and knows the language.
    pub(super) fn is_ready(self, models: &Path, locale: &str) -> bool {
        let files = self.installed(models, locale);
        !files.is_empty() && files.iter().all(|(file, path)| file.is_ready(path))
    }
}

/// The model to suggest for a locale: the fast one that heard the names of
/// sounds best, and Whisper where there is none. Measured on single words, as
/// docs/development.md tells.
pub(super) fn recommended(locale: &str) -> Kind {
    match language_of(locale) {
        "de" | "en" => Kind::MoonshineSmall,
        "es" | "ja" | "zh" => Kind::MoonshineTiny,
        _ => Kind::Whisper,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LOCALES: [&str; 6] = ["en", "de", "es", "fr", "ja", "zh-Hans"];

    #[test]
    fn every_file_is_pinned_to_one_revision_and_one_checksum() {
        for kind in KINDS {
            for locale in LOCALES {
                for file in kind.files(locale) {
                    crate::modelfile::assert_pinned(file);
                }
            }
        }
    }

    #[test]
    fn moonshine_files_are_in_the_order_the_engine_takes_them() {
        for kind in [Kind::MoonshineTiny, Kind::MoonshineSmall] {
            for locale in LOCALES {
                let names: Vec<_> = kind.files(locale).iter().map(|file| file.name()).collect();
                assert!(names.is_empty() || names == files::FILES);
            }
        }
    }

    #[test]
    fn the_suggested_model_knows_the_language() {
        for locale in LOCALES {
            assert!(!recommended(locale).files(locale).is_empty(), "{locale}");
        }
        assert_eq!(recommended("fr"), Kind::Whisper);
        assert!(Kind::MoonshineTiny.files("fr").is_empty());
        assert!(Kind::MoonshineSmall.files("zh-Hans").is_empty());
    }

    #[test]
    fn languages_and_models_do_not_share_a_file() {
        let mut paths = Vec::new();
        for kind in KINDS {
            for locale in LOCALES {
                if kind == Kind::Whisper && locale != "en" {
                    continue;
                }
                paths.extend(
                    kind.installed(Path::new("m"), locale)
                        .into_iter()
                        .map(|(_, p)| p),
                );
            }
        }
        let count = paths.len();
        paths.sort();
        paths.dedup();
        assert_eq!(paths.len(), count);
        // Where earlier versions put it: nobody downloads it twice.
        assert!(paths.contains(&Path::new("m").join("whisper").join("ggml-base-q5_1.bin")));
    }

    #[test]
    fn ids_lead_back_to_the_model() {
        for kind in KINDS {
            assert_eq!(Kind::from_id(kind.id()), Some(kind));
        }
        assert_eq!(Kind::from_id("../whisper"), None);
    }

    #[test]
    fn a_model_is_ready_once_every_file_is_there() {
        let dir = tempfile::tempdir().unwrap();
        let files = Kind::MoonshineTiny.installed(dir.path(), "de");
        for (file, path) in &files {
            assert!(!Kind::MoonshineTiny.is_ready(dir.path(), "de"));
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::File::create(path)
                .unwrap()
                .set_len(file.bytes)
                .unwrap();
        }
        assert!(Kind::MoonshineTiny.is_ready(dir.path(), "de"));
        assert!(!Kind::MoonshineTiny.is_ready(dir.path(), "en"));
        assert!(!Kind::MoonshineTiny.is_ready(dir.path(), "fr"));
    }
}
