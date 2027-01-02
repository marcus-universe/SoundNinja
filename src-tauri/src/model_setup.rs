//! The app without a window, as the Windows installer starts it to download
//! the models that were ticked there:
//!
//! ```text
//! soundninja --install-models <models folder> <locale> <status file> <id,id,…>
//! ```
//!
//! This way the installer has no addresses and checksums of its own: a model
//! that comes with the installation is fetched and checked by the same code as
//! one from the settings.
//!
//! The status file has one line for each model, in the order they were asked
//! for: percent, or `done`, `failed`, `cancelled`. Creating a file of the same
//! name plus `.cancel` ends the downloads.

use crate::audio::stems::models::Model;
use crate::modelfile::{self, ModelFile};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

const FLAG: &str = "--install-models";

type Files = Vec<(&'static ModelFile, PathBuf)>;

#[derive(Debug, PartialEq)]
struct Request {
    models: PathBuf,
    locale: String,
    status: PathBuf,
    ids: Vec<String>,
}

/// `None` when the app was started as usual.
fn parse(args: impl IntoIterator<Item = OsString>) -> Option<Result<Request, String>> {
    let mut args = args.into_iter().skip(1);
    if args.next()? != FLAG {
        return None;
    }
    let rest: Vec<_> = args.collect();
    let [models, locale, status, ids] = rest.as_slice() else {
        return Some(Err(format!(
            "usage: {FLAG} <models folder> <locale> <status file> <ids>"
        )));
    };
    Some(Ok(Request {
        models: models.into(),
        locale: locale.to_string_lossy().into_owned(),
        status: status.into(),
        ids: ids
            .to_string_lossy()
            .split(',')
            .filter(|id| !id.is_empty())
            .map(str::to_owned)
            .collect(),
    }))
}

/// The files of a model, none when this build, computer or language has no
/// use for it.
fn files_of(id: &str, models: &Path, locale: &str) -> Files {
    if let Some(model) = Model::from_id(id) {
        return if cfg!(feature = "stems") {
            vec![(model.file(), model.path(models))]
        } else {
            Vec::new()
        };
    }
    if !crate::speech::available() {
        return Vec::new();
    }
    crate::speech::files_of(id, models, locale)
}

/// Writes the status for the installer, which reads it a few times a second.
/// Windows refuses the write while it does, so this tries again.
fn tell(status: &Path, lines: &[String]) {
    for _ in 0..20 {
        if std::fs::write(status, lines.join("\r\n")).is_ok() {
            return;
        }
        std::thread::sleep(Duration::from_millis(15));
    }
}

/// Downloads one after the other. One that fails does not keep the others
/// from being tried. True when all of them are there.
fn install(models: &[Files], status: &Path, cancel: &AtomicBool) -> bool {
    let mut lines = vec!["0".to_owned(); models.len()];
    tell(status, &lines);
    for (index, files) in models.iter().enumerate() {
        let result = if files.is_empty() {
            Err("not a model for this build and language".into())
        } else {
            let mut told = 0;
            modelfile::download_all(files, cancel, |percent| {
                // 100 is said as `done`, after the last check.
                let percent = (percent as u32).min(99);
                if percent > told {
                    told = percent;
                    lines[index] = percent.to_string();
                    tell(status, &lines);
                }
            })
        };
        lines[index] = match result {
            Ok(()) => "done",
            Err(e) if e == "cancelled" => "cancelled",
            Err(e) => {
                eprintln!("model {}: {e}", index + 1);
                "failed"
            }
        }
        .into();
        tell(status, &lines);
    }
    lines.iter().all(|line| line == "done")
}

/// Does what the installer asks for. `None` when this is a usual start of the
/// app, otherwise the exit code of the process.
pub fn run_from_args() -> Option<i32> {
    let request = match parse(std::env::args_os())? {
        Ok(request) => request,
        Err(e) => {
            eprintln!("{e}");
            return Some(2);
        }
    };
    let cancel = Arc::new(AtomicBool::new(false));
    let mut stop = request.status.clone().into_os_string();
    stop.push(".cancel");
    let stop = PathBuf::from(stop);
    let flag = cancel.clone();
    // Ends with the process.
    std::thread::spawn(move || {
        while !stop.exists() {
            std::thread::sleep(Duration::from_millis(100));
        }
        flag.store(true, Ordering::SeqCst);
    });
    let models: Vec<_> = request
        .ids
        .iter()
        .map(|id| files_of(id, &request.models, &request.locale))
        .collect();
    Some(i32::from(!install(&models, &request.status, &cancel)))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// With plain line ends, also in a checkout that git gave Windows ones.
    fn installer() -> String {
        include_str!("../installer/models.nsh").replace("\r\n", "\n")
    }

    fn args(list: &[&str]) -> Vec<OsString> {
        list.iter().map(OsString::from).collect()
    }

    #[test]
    fn a_usual_start_is_left_alone() {
        assert_eq!(parse(args(&["soundninja"])), None);
        assert_eq!(parse(args(&["soundninja", "board.snproj"])), None);
        assert_eq!(parse(args(&["soundninja", "x", FLAG])), None);
        assert!(parse(args(&["soundninja", FLAG, "models"])).is_some_and(|r| r.is_err()));
    }

    #[test]
    fn reads_what_the_installer_asks_for() {
        let request = parse(args(&[
            "s",
            FLAG,
            "C:\\a b",
            "de",
            "st.txt",
            "demucs,,whisper-base",
        ]));
        let request = request.unwrap().unwrap();
        assert_eq!(request.models, PathBuf::from("C:\\a b"));
        assert_eq!(request.locale, "de");
        assert_eq!(request.ids, ["demucs", "whisper-base"]);
    }

    /// Files of the right size count as installed, so nothing is downloaded.
    #[test]
    fn tells_what_became_of_each_model() {
        let dir = tempfile::tempdir().unwrap();
        let there = crate::speech::files_of("moonshine-tiny", dir.path(), "de");
        for (file, path) in &there {
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            let made = std::fs::File::create(path).unwrap();
            made.set_len(file.bytes).unwrap();
        }
        let status = dir.path().join("status.txt");
        let models = [there, Vec::new()];
        assert!(!install(&models, &status, &AtomicBool::new(false)));
        let text = std::fs::read_to_string(&status).unwrap();
        assert_eq!(text, "done\r\nfailed");

        assert!(!install(&models[..1], &status, &AtomicBool::new(true)));
        assert_eq!(std::fs::read_to_string(&status).unwrap(), "cancelled");
        assert!(install(&models[..1], &status, &AtomicBool::new(false)));
    }

    /// The installer shows sizes before the app is unpacked, so it has a table
    /// of its own. This keeps it true.
    #[test]
    fn the_installer_shows_the_real_sizes_and_languages() {
        for id in ["moonshine-small", "moonshine-tiny", "whisper-base"] {
            for locale in ["en", "de", "es", "fr", "ja", "zh-Hans"] {
                let files = crate::speech::files_of(id, Path::new("m"), locale);
                let bytes: u64 = files.iter().map(|(file, _)| file.bytes).sum();
                let size = (bytes as f64 / 1e6).round();
                let line = format!("!insertmacro ModelSize \"{id}\" \"{locale}\" {size}\n");
                assert!(installer().contains(&line), "models.nsh lacks: {line}");
                // What the installer looks for to say "installed".
                if let Some((file, _)) = files.last() {
                    assert!(installer().contains(file.name()), "{}", file.name());
                }
            }
        }
        for (model, name) in Model::ALL.into_iter().zip(["ROFORMER_SIZE", "DEMUCS_SIZE"]) {
            let size = (model.file().bytes as f64 / 1e6).round();
            let line = format!("!define {name} {size}\n");
            assert!(installer().contains(&line), "models.nsh lacks: {line}");
            let file = model.path(Path::new(""));
            let file = file.to_str().unwrap().replace('/', "\\");
            assert!(installer().contains(&format!("\"{file}\"")), "{file}");
            assert!(installer().contains(model.id()));
        }
    }

    #[test]
    fn the_installer_links_to_the_pages_the_files_come_from() {
        let mut files = crate::speech::files_of("whisper-base", Path::new("m"), "en");
        files.extend(crate::speech::files_of(
            "moonshine-tiny",
            Path::new("m"),
            "en",
        ));
        files.extend(crate::speech::files_of(
            "moonshine-small",
            Path::new("m"),
            "en",
        ));
        files.extend(Model::ALL.map(|model| (model.file(), PathBuf::new())));
        for (file, _) in files {
            let page = file.url.split("/resolve/").next().unwrap();
            let page = page.trim_start_matches("https://");
            assert!(installer().contains(&format!("\"{page}\"")), "{page}");
        }
    }
}
