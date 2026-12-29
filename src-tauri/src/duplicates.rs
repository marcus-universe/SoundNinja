//! Finds sound files with the same content.

use rayon::prelude::*;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashSet};
use std::fs::{self, File};
use std::io::Read;
use std::path::Path;

use crate::task::run_blocking;

/// Files that are the same byte for byte.
#[derive(Debug, PartialEq, Serialize)]
pub struct DuplicateFiles {
    /// Of one of them, in bytes.
    pub size: u64,
    /// What there would be to gain on disk. Less than one size per extra path
    /// when some of the paths lead to the same file.
    pub wasted: u64,
    /// In the order they were asked about.
    pub paths: Vec<String>,
}

/// Which of these files have the same content, the largest gain first. A file
/// that cannot be read is left out.
///
/// Only files of the same size are read, so a board without duplicates costs
/// one `stat` per sound.
#[tauri::command]
pub async fn find_duplicate_files(paths: Vec<String>) -> Result<Vec<DuplicateFiles>, String> {
    run_blocking(move || Ok(find(&paths))).await
}

fn find(paths: &[String]) -> Vec<DuplicateFiles> {
    let mut by_size: BTreeMap<u64, Vec<&String>> = BTreeMap::new();
    for path in paths {
        match fs::metadata(path) {
            // Empty files are all the same and none of them is a sound.
            Ok(meta) if meta.is_file() && meta.len() > 0 => {
                by_size.entry(meta.len()).or_default().push(path);
            }
            _ => {}
        }
    }
    let candidates: Vec<(u64, &String)> = by_size
        .into_iter()
        .filter(|(_, paths)| paths.len() > 1)
        .flat_map(|(size, paths)| paths.into_iter().map(move |path| (size, path)))
        .collect();
    let hashed: Vec<_> = candidates
        .into_par_iter()
        .filter_map(|(size, path)| Some(((size, hash(Path::new(path))?), path)))
        .collect();

    let mut same: BTreeMap<_, Vec<&String>> = BTreeMap::new();
    for (key, path) in hashed {
        same.entry(key).or_default().push(path);
    }
    let mut out: Vec<DuplicateFiles> = same
        .into_iter()
        .filter(|(_, paths)| paths.len() > 1)
        .map(|((size, _), paths)| {
            // Two paths can lead to one file, through a link for example.
            let files: HashSet<_> = paths
                .iter()
                .map(|path| fs::canonicalize(path).unwrap_or_else(|_| path.into()))
                .collect();
            DuplicateFiles {
                size,
                wasted: size * (files.len() as u64 - 1),
                paths: paths.into_iter().cloned().collect(),
            }
        })
        .collect();
    out.sort_by_key(|group| std::cmp::Reverse(group.wasted));
    out
}

fn hash(path: &Path) -> Option<[u8; 32]> {
    let mut file = File::open(path).ok()?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = file.read(&mut buf).ok()?;
        if n == 0 {
            return Some(hasher.finalize().into());
        }
        hasher.update(&buf[..n]);
    }
}

#[cfg(test)]
mod tests {
    use super::find;

    #[test]
    fn files_are_the_same_by_content_not_by_size_or_name() {
        let dir = tempfile::tempdir().unwrap();
        let file = |name: &str, content: &[u8]| {
            let path = dir.path().join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, content).unwrap();
            path.to_string_lossy().into_owned()
        };
        let a = file("a.mp3", b"horn");
        let b = file("x/a.mp3", b"HORN");
        let c = file("x/c.wav", b"horn");
        let long = file("long.mp3", b"a much longer sound");
        let long2 = file("long2.mp3", b"a much longer sound");
        let empty = file("empty.mp3", b"");
        let empty2 = file("empty2.mp3", b"");
        let gone = dir.path().join("gone.mp3").to_string_lossy().into_owned();

        let all = [&a, &b, &empty, &long, &gone, &c, &empty2, &long2].map(String::clone);
        let found = find(&all);
        assert_eq!(found.len(), 2);
        // The largest gain first.
        assert_eq!(
            (found[0].size, found[0].wasted, &found[0].paths),
            (19, 19, &vec![long, long2])
        );
        assert_eq!(
            (found[1].size, found[1].wasted, &found[1].paths),
            (4, 4, &vec![a, c])
        );
        assert_eq!(find(&[]), []);
    }

    #[cfg(unix)]
    #[test]
    fn two_paths_to_one_file_waste_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let real = dir.path().join("a.mp3");
        let link = dir.path().join("b.mp3");
        std::fs::write(&real, b"horn").unwrap();
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let paths = [real, link].map(|p| p.to_string_lossy().into_owned());
        let found = find(&paths);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].wasted, 0);
    }
}
