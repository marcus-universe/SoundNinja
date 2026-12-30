//! Models the user downloads: fetched once into the app data folder, checked
//! against the checksum of the published file, checked again when loaded.
//!
//! No model is part of the app. Used by stem separation (`audio::roformer`)
//! and speech input (`speech`).

use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

/// One published model file.
pub struct ModelFile {
    /// Names one revision, never a branch: what a branch points to can be
    /// replaced at any time.
    pub url: &'static str,
    /// Exact size. Enough to tell whether the file is installed without
    /// reading it; that it is the right file is what the checksum says.
    pub bytes: u64,
    /// SHA-256, lowercase hex.
    pub sha256: &'static str,
}

/// Lower-case hex of a digest. sha2 0.11 hands back a plain byte array that
/// no longer formats itself with `{:x}`.
pub(crate) fn to_hex(bytes: &[u8]) -> String {
    use std::fmt::Write as _;
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        // Writing to a `String` cannot fail.
        let _ = write!(out, "{byte:02x}");
    }
    out
}

fn has_size(path: &Path, bytes: u64) -> bool {
    fs::metadata(path).is_ok_and(|meta| meta.is_file() && meta.len() == bytes)
}

fn read_verified(path: &Path, expected_hex: &str) -> Result<Vec<u8>, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    if to_hex(&Sha256::digest(&bytes)).eq_ignore_ascii_case(expected_hex) {
        return Ok(bytes);
    }
    let _ = fs::remove_file(path);
    Err("The model on disk is damaged. It was removed; start again to download it.".into())
}

impl ModelFile {
    /// The file name, the last part of the address.
    pub fn name(&self) -> &'static str {
        self.url.rsplit('/').next().unwrap_or(self.url)
    }

    /// Whether the model looks installed at `path`. Asked often, so it only
    /// looks at the size; [`Self::read_verified`] checks the content.
    pub fn is_ready(&self, path: &Path) -> bool {
        has_size(path, self.bytes)
    }

    /// Reads the installed model and makes sure it is the published one. A
    /// file that is not (cut short, damaged on disk, put there by something
    /// else) is removed, so that it can be downloaded again.
    ///
    /// The bytes that were checked are the bytes to load: checking the file
    /// and then having an engine open it again would leave a moment in which
    /// it can be swapped.
    pub fn read_verified(&self, path: &Path) -> Result<Vec<u8>, String> {
        read_verified(path, self.sha256)
    }

    /// What a finished download has to be before it becomes the model file.
    fn check(&self, bytes: u64, sha256_hex: &str) -> Result<(), String> {
        if bytes != self.bytes {
            return Err(format!(
                "The download is incomplete ({bytes} of {} bytes). Check the network and try again.",
                self.bytes
            ));
        }
        if !sha256_hex.eq_ignore_ascii_case(self.sha256) {
            return Err(
                "The downloaded file is not the published model (checksum mismatch).".into(),
            );
        }
        Ok(())
    }

    /// Downloads to a `.part` file next to `dest`, checks it and renames it
    /// into place. Returns at once when the model is there already.
    ///
    /// `progress` gets percent, 0–100. Setting `cancel` ends the download
    /// before its next read from the network with `Err("cancelled")`; the
    /// caller clears the flag before it starts one.
    pub fn download(
        &self,
        dest: &Path,
        cancel: &AtomicBool,
        mut progress: impl FnMut(f32),
    ) -> Result<(), String> {
        if self.is_ready(dest) {
            progress(100.0);
            return Ok(());
        }
        let mut part = dest.as_os_str().to_owned();
        part.push(".part");
        let part = Path::new(&part);
        let result = self.fetch(part, cancel, &mut progress);
        if let Err(e) = result {
            let _ = fs::remove_file(part);
            return Err(e);
        }
        // Windows does not rename over a file that is there.
        let _ = fs::remove_file(dest);
        fs::rename(part, dest).map_err(|e| e.to_string())?;
        progress(100.0);
        Ok(())
    }

    fn fetch(
        &self,
        part: &Path,
        cancel: &AtomicBool,
        progress: &mut impl FnMut(f32),
    ) -> Result<(), String> {
        progress(0.0);
        let mut resp = reqwest::blocking::Client::builder()
            .timeout(std::time::Duration::from_secs(60 * 30))
            .build()
            .map_err(|e| e.to_string())?
            .get(self.url)
            .header("User-Agent", "SoundNinja")
            .send()
            .map_err(|e| format!("Download request failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Download failed: HTTP {}", resp.status()));
        }

        let mut file = File::create(part).map_err(|e| e.to_string())?;
        let mut hasher = Sha256::new();
        let mut downloaded: u64 = 0;
        let mut told = 0.0f32;
        let mut buf = vec![0u8; 1024 * 64];
        loop {
            if cancel.load(Ordering::SeqCst) {
                return Err("cancelled".into());
            }
            let n = resp.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            hasher.update(&buf[..n]);
            downloaded += n as u64;
            // A reader that answers with more than was published is cut off
            // here instead of filling the disk.
            if downloaded > self.bytes {
                break;
            }
            let pct = downloaded as f32 / self.bytes as f32 * 100.0;
            if pct - told >= 0.5 {
                told = pct;
                progress(pct);
            }
        }
        // On disk before it takes the model's name: a file of the right size
        // with holes in it would only be found out when the model is loaded.
        file.sync_all().map_err(|e| e.to_string())?;
        self.check(downloaded, &to_hex(&hasher.finalize()))
    }
}

/// Downloads a model that consists of several files, each checked on its own.
/// `progress` gets percent of all of them together. Files that are there
/// already are kept, also those of a download that was cancelled: the next one
/// goes on from there.
pub fn download_all(
    files: &[(&ModelFile, std::path::PathBuf)],
    cancel: &AtomicBool,
    mut progress: impl FnMut(f32),
) -> Result<(), String> {
    let total: u64 = files.iter().map(|(file, _)| file.bytes).sum();
    let mut done = 0;
    for (file, dest) in files {
        if cancel.load(Ordering::SeqCst) {
            return Err("cancelled".into());
        }
        if let Some(dir) = dest.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        file.download(dest, cancel, |pct| {
            let bytes = done as f64 + file.bytes as f64 * f64::from(pct) / 100.0;
            progress((bytes / total as f64 * 100.0) as f32);
        })?;
        done += file.bytes;
    }
    Ok(())
}

/// Checks that a model names one revision and one checksum. For the tests of
/// the modules that define one.
#[cfg(test)]
pub(crate) fn assert_pinned(model: &ModelFile) {
    assert_eq!(model.sha256.len(), 64);
    assert!(model
        .sha256
        .bytes()
        .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
    // A branch name can be pointed at another file; a commit cannot.
    let revision = model
        .url
        .split("/resolve/")
        .nth(1)
        .and_then(|rest| rest.split('/').next())
        .expect("a resolve URL");
    assert_eq!(revision.len(), 40, "{revision}");
    assert!(
        revision.bytes().all(|b| b.is_ascii_hexdigit()),
        "{revision}"
    );
}

#[cfg(test)]
mod tests {
    use super::{has_size, read_verified, to_hex, ModelFile};
    use sha2::{Digest, Sha256};
    use std::io::{Read as _, Write as _};
    use std::sync::atomic::AtomicBool;

    const SHA: &str = "b86b6224ff34d6d34c2530e0d41495b6a2c12db46acc1a7a5c7f64d2352807e9";
    const MODEL: ModelFile = ModelFile {
        url: "",
        bytes: 1000,
        sha256: SHA,
    };

    #[test]
    fn a_download_must_have_the_exact_size_and_checksum() {
        assert_eq!(MODEL.check(1000, SHA), Ok(()));
        assert_eq!(MODEL.check(1000, &SHA.to_uppercase()), Ok(()));
        assert!(MODEL.check(999, SHA).is_err());
        assert!(MODEL.check(1000, &"0".repeat(64)).is_err());
        assert!(MODEL.check(1000, "").is_err());
    }

    #[test]
    fn installed_means_a_file_of_exactly_the_models_size() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("m.bin");
        assert!(!has_size(&path, 4));
        std::fs::write(&path, b"abc").unwrap();
        assert!(!has_size(&path, 4));
        std::fs::write(&path, b"abcd").unwrap();
        assert!(has_size(&path, 4));
        assert!(!has_size(dir.path(), 4));
    }

    #[test]
    fn a_model_file_that_is_not_the_published_one_is_removed() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("m.bin");
        std::fs::write(&path, b"soundninja-model").unwrap();
        let hex = to_hex(&Sha256::digest(b"soundninja-model"));
        // What is handed on is what was checked.
        assert_eq!(read_verified(&path, &hex), Ok(b"soundninja-model".to_vec()));
        assert!(path.exists());

        std::fs::write(&path, b"soundninja-mOdel").unwrap();
        assert!(read_verified(&path, &hex).is_err());
        assert!(
            !path.exists(),
            "the damaged file would be loaded on the next try"
        );
    }

    /// Answers one request with `body` on a local port.
    fn serve(body: &'static [u8]) -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/m.bin", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let _ = stream.read(&mut [0u8; 2048]);
            let head = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(body);
        });
        url
    }

    fn model(url: String, content: &[u8]) -> ModelFile {
        ModelFile {
            url: url.leak(),
            bytes: content.len() as u64,
            sha256: to_hex(&Sha256::digest(content)).leak(),
        }
    }

    #[test]
    fn only_the_published_file_gets_the_name_of_the_model() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("m.bin");
        let go = AtomicBool::new(false);

        let good = model(serve(b"the model"), b"the model");
        let mut last = -1.0;
        good.download(&dest, &go, |pct| last = pct).unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), b"the model");
        assert_eq!(last, 100.0);

        // The same size, other bytes; and one that never ends in time.
        for sent in [&b"tHe model"[..], b"the model and more"] {
            std::fs::remove_file(&dest).ok();
            let bad = model(serve(sent), b"the model");
            assert!(bad.download(&dest, &go, |_| {}).is_err());
            assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
        }
    }

    #[test]
    fn a_model_of_several_files_has_one_progress() {
        let dir = tempfile::tempdir().unwrap();
        let (big, small) = (
            model(serve(b"nine bytes"), b"nine bytes"),
            model(serve(b"small"), b"small"),
        );
        let files = [
            (&big, dir.path().join("de/big")),
            (&small, dir.path().join("de/small")),
        ];
        let mut told = Vec::new();
        super::download_all(&files, &AtomicBool::new(false), |pct| told.push(pct)).unwrap();
        assert!(told.is_sorted(), "{told:?}");
        assert!((told.last().unwrap() - 100.0).abs() < 0.01);
        assert!(files.iter().all(|(file, path)| file.is_ready(path)));
    }

    #[test]
    fn a_wrong_file_ends_the_download_and_the_others_stay() {
        let dir = tempfile::tempdir().unwrap();
        let (good, bad) = (
            model(serve(b"good"), b"good"),
            model(serve(b"evil"), b"fine"),
        );
        let files = [
            (&good, dir.path().join("good")),
            (&bad, dir.path().join("bad")),
        ];
        assert!(super::download_all(&files, &AtomicBool::new(false), |_| {}).is_err());
        assert!(files[0].1.exists());
        assert!(!files[1].1.exists());
        // The next try fetches only what is missing: the server is gone.
        let again = [(&good, files[0].1.clone())];
        super::download_all(&again, &AtomicBool::new(false), |_| {}).unwrap();
        // Cancelled before the second file.
        let cancelled = super::download_all(&files, &AtomicBool::new(true), |_| {});
        assert_eq!(cancelled, Err("cancelled".into()));
        assert!(files[0].1.exists());
    }

    #[test]
    fn a_cancelled_download_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("m.bin");
        let model = model(serve(b"the model"), b"the model");
        assert_eq!(
            model.download(&dest, &AtomicBool::new(true), |_| {}),
            Err("cancelled".into())
        );
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    }
}
