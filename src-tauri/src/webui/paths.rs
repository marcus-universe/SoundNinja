//! Which files a browser on the network may ask the desktop for.
//!
//! Two questions, asked in this order:
//!
//! 1. Does the path, as it is written, lie inside a folder the desktop
//!    published? Answered from the text alone.
//! 2. Does it still, once links are followed? Answered by the file system.
//!
//! The order matters. Asking the file system about a path already opens it,
//! and on Windows opening `\\some-host\share\x` makes the machine log in to
//! `some-host` with the user's credentials. A path a browser sent must
//! therefore never reach the file system before the first question is
//! answered with yes.

use std::path::PathBuf;

const SEP: char = std::path::MAIN_SEPARATOR;

/// A folder the desktop published.
#[derive(Clone, Debug)]
pub(crate) struct Root {
    path: PathBuf,
    /// The folder in the form paths are compared in, see [`comparable`].
    text: String,
}

impl Root {
    /// `None` for anything but a full path: a relative one would be judged
    /// against wherever the app happens to run.
    pub(crate) fn new(path: &str) -> Option<Self> {
        Some(Self {
            text: comparable(path)?,
            path: PathBuf::from(path),
        })
    }

    /// Whether two roots are the same folder, as far as the text tells.
    pub(crate) fn same_as(&self, other: &Root) -> bool {
        self.text == other.text
    }

    fn names(&self, text: &str) -> bool {
        text.strip_prefix(self.text.as_str())
            .is_some_and(|rest| rest.is_empty() || rest.starts_with(SEP))
    }
}

/// Where a path a browser asked for leads.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Located {
    /// Inside a published folder; this is the file or folder itself, links
    /// followed.
    Inside(PathBuf),
    /// Named inside a published folder, but nothing is there.
    Missing,
    /// Everything else. Never opened.
    Outside,
}

/// The first question: is the path, as written, inside one of `roots`?
/// Does not touch the file system.
pub(crate) fn named_inside(raw: &str, roots: &[Root]) -> bool {
    comparable(raw).is_some_and(|text| roots.iter().any(|root| root.names(&text)))
}

/// Both questions. Reads the file system, so it belongs on a blocking thread.
pub(crate) fn locate(raw: &str, roots: &[Root]) -> Located {
    if !named_inside(raw, roots) {
        return Located::Outside;
    }
    let canon = match std::fs::canonicalize(raw) {
        Ok(canon) => canon,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Located::Missing,
        Err(_) => return Located::Outside,
    };
    // The folders are resolved now, not when they were published: one that
    // was created since then counts, and so does one that was moved.
    let inside = roots
        .iter()
        .any(|root| std::fs::canonicalize(&root.path).is_ok_and(|root| canon.starts_with(root)));
    if inside {
        Located::Inside(canon)
    } else {
        Located::Outside
    }
}

/// A full path in the one form two paths can be compared in as text:
/// separators unified, empty and `.` parts dropped, no separator at the end,
/// and on Windows lower case with the `\\?\` prefix removed.
///
/// `None` when the path is not a full path to a file or folder, or when it
/// climbs with `..`: `themes/../../secret` starts in the themes folder and
/// ends somewhere else.
fn comparable(path: &str) -> Option<String> {
    if path.is_empty() || path.contains('\0') {
        return None;
    }
    let (mut out, rest) = split_head(path)?;
    for part in rest.split(SEP) {
        match part {
            "" | "." => {}
            ".." => return None,
            name if names_device(name) => return None,
            name => {
                out.push(SEP);
                out.push_str(name);
            }
        }
    }
    Some(if cfg!(windows) {
        out.to_lowercase()
    } else {
        out
    })
}

/// Whether a part of a path is one of the names Windows keeps for devices
/// (`NUL`, `COM1`, `CONIN$`, ...). They name the device in whatever folder
/// they are written, with or without an extension, so opening
/// `themes\COM1.json` opens a serial port.
fn names_device(part: &str) -> bool {
    if !cfg!(windows) {
        return false;
    }
    let stem = part
        .split(['.', ':'])
        .next()
        .unwrap_or("")
        .trim_end_matches(' ');
    let stem = stem.to_ascii_uppercase();
    // One digit follows, and Windows takes the superscript ones as well.
    let numbered = |prefix: &str| {
        stem.strip_prefix(prefix).is_some_and(|rest| {
            let mut chars = rest.chars();
            matches!(
                (chars.next(), chars.next()),
                (Some('0'..='9' | '¹' | '²' | '³'), None)
            )
        })
    };
    matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || numbered("COM")
        || numbered("LPT")
}

/// Splits a full path into what it starts from and the parts below that.
#[cfg(not(windows))]
fn split_head(path: &str) -> Option<(String, String)> {
    path.starts_with(SEP)
        .then(|| (String::new(), path.to_owned()))
}

/// Splits a full path into what it starts from and the parts below that:
/// `C:` and the rest, or, for a network share, one `\` and
/// `\host\share\...`, which the caller joins back to `\\host\share\...`.
///
/// Device paths (`\\.\pipe\x`, `\\?\Volume{..}`) and paths relative to the
/// current drive or folder (`\x`, `C:x`) are not paths to a file in a folder.
#[cfg(windows)]
fn split_head(path: &str) -> Option<(String, String)> {
    let path = path.replace('/', "\\");
    let path = match path.strip_prefix(r"\\?\UNC\") {
        Some(share) => format!(r"\\{share}"),
        None => path
            .strip_prefix(r"\\?\")
            .map(str::to_owned)
            .unwrap_or(path),
    };
    if path.starts_with(r"\\.\") || path.starts_with(r"\\?\") {
        return None;
    }
    if let Some(share) = path.strip_prefix(r"\\") {
        // Host and share name are both needed to name a folder.
        let named = share.split('\\').filter(|part| !part.is_empty()).count() >= 2;
        return named.then(|| ("\\".to_owned(), share.to_owned()));
    }
    let mut chars = path.chars();
    let drive = chars.next().filter(char::is_ascii_alphabetic)?;
    if chars.next() != Some(':') {
        return None;
    }
    let rest = chars.as_str();
    (rest.is_empty() || rest.starts_with('\\')).then(|| (format!("{drive}:"), rest.to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn roots(paths: &[&str]) -> Vec<Root> {
        paths
            .iter()
            .map(|path| Root::new(path).expect("a full path"))
            .collect()
    }

    #[cfg(windows)]
    #[test]
    fn a_path_is_judged_by_its_text_before_anything_is_opened() {
        let themes = roots(&[r"C:\Users\me\Themes"]);
        for inside in [
            r"C:\Users\me\Themes",
            r"C:\Users\me\Themes\dark\theme.json",
            // Names that only look like a device's.
            r"C:\Users\me\Themes\console.json",
            r"C:\Users\me\Themes\com10\nul2.png",
            r"C:\Users\me\Themes\com¹²\lpt⁴.png",
            r"c:/users/ME/themes/dark/theme.json",
            r"C:\Users\me\Themes\\dark\.\theme.json",
            r"\\?\C:\Users\me\Themes\dark",
        ] {
            assert!(named_inside(inside, &themes), "{inside}");
        }
        for outside in [
            r"C:\Users\me\Themes\..\secret.txt",
            r"C:\Users\me\Themes2\theme.json",
            r"C:\Users\me",
            r"D:\Users\me\Themes\theme.json",
            r"Themes\theme.json",
            r"\Users\me\Themes\theme.json",
            r"C:Users\me\Themes\theme.json",
            // Another machine, a pipe, a volume: opening these is the harm.
            r"\\evil-host\share\x",
            r"\\evil-host@SSL@443\share\x",
            r"//evil-host/share/x",
            r"\\?\UNC\evil-host\share\x",
            r"\\.\pipe\x",
            r"\\?\Volume{0}\x",
            r"\\?\GLOBALROOT\Device\x",
            // Devices by their old names, which work in any folder.
            r"C:\Users\me\Themes\NUL",
            r"C:\Users\me\Themes\com1.json",
            r"C:\Users\me\Themes\dark\CONIN$",
            r"C:\Users\me\Themes\lpt9 .txt",
            r"C:\Users\me\Themes\COM¹",
            r"C:\Users\me\Themes\dark\lpt³.json",
            r"C:\Users\me\Themes\aux:stream",
            "",
            "C:\\Users\\me\\Themes\\a\0b",
        ] {
            assert!(!named_inside(outside, &themes), "{outside}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_published_folder_on_a_share_admits_only_that_share() {
        let themes = roots(&[r"\\nas\media\themes"]);
        assert!(named_inside(r"\\nas\media\themes\dark\theme.json", &themes));
        assert!(named_inside(r"\\?\UNC\NAS\media\themes\dark", &themes));
        assert!(!named_inside(r"\\nas\media\other\x", &themes));
        assert!(!named_inside(r"\\evil\media\themes\x", &themes));
        assert!(!named_inside(r"\\nas", &themes));
    }

    #[cfg(not(windows))]
    #[test]
    fn a_path_is_judged_by_its_text_before_anything_is_opened() {
        let themes = roots(&["/home/me/themes"]);
        for inside in [
            "/home/me/themes",
            "/home/me/themes/dark/theme.json",
            "/home/me/themes//dark/./theme.json",
            "/home/me/themes/",
        ] {
            assert!(named_inside(inside, &themes), "{inside}");
        }
        for outside in [
            "/home/me/themes/../secret.txt",
            "/home/me/themes2/theme.json",
            "/home/me",
            // Case matters here.
            "/home/me/Themes/theme.json",
            "themes/theme.json",
            "",
            "/home/me/themes/a\0b",
        ] {
            assert!(!named_inside(outside, &themes), "{outside}");
        }
    }

    #[test]
    fn only_full_paths_can_be_published() {
        assert!(Root::new("themes").is_none());
        assert!(Root::new("").is_none());
        let here = std::env::temp_dir();
        let root = Root::new(&here.to_string_lossy()).expect("a full path");
        assert!(root.same_as(&Root::new(&format!("{}{SEP}", here.to_string_lossy())).unwrap()));
        assert!(Root::new(&here.join("..").to_string_lossy()).is_none());
    }

    #[test]
    fn a_path_is_followed_to_where_it_leads() {
        let dir = tempfile::tempdir().unwrap();
        let themes = dir.path().join("themes");
        std::fs::create_dir_all(themes.join("dark")).unwrap();
        let file = themes.join("dark").join("theme.json");
        std::fs::write(&file, b"{}").unwrap();
        std::fs::write(dir.path().join("secret.txt"), b"secret").unwrap();
        let allowed = roots(&[&themes.to_string_lossy()]);

        let located = locate(&file.to_string_lossy(), &allowed);
        assert_eq!(
            located,
            Located::Inside(std::fs::canonicalize(&file).unwrap())
        );
        assert_eq!(
            locate(&themes.join("none.json").to_string_lossy(), &allowed),
            Located::Missing
        );
        let secret = dir.path().join("secret.txt");
        assert_eq!(
            locate(&secret.to_string_lossy(), &allowed),
            Located::Outside
        );
        let climbing = themes.join("..").join("secret.txt");
        assert_eq!(
            locate(&climbing.to_string_lossy(), &allowed),
            Located::Outside
        );
        assert_eq!(locate(&file.to_string_lossy(), &[]), Located::Outside);
    }

    /// The folder may not be there yet when the desktop publishes it.
    #[test]
    fn a_folder_created_after_it_was_published_counts() {
        let dir = tempfile::tempdir().unwrap();
        let fonts = dir.path().join("fonts");
        let allowed = roots(&[&fonts.to_string_lossy()]);
        assert_eq!(locate(&fonts.to_string_lossy(), &allowed), Located::Missing);

        std::fs::create_dir_all(&fonts).unwrap();
        std::fs::write(fonts.join("a.ttf"), b"font").unwrap();
        let located = locate(&fonts.join("a.ttf").to_string_lossy(), &allowed);
        assert!(matches!(located, Located::Inside(_)), "{located:?}");
    }

    /// A link inside a published folder is judged by what it points to. A
    /// junction, because making one needs no special rights on Windows.
    #[cfg(windows)]
    #[test]
    fn a_link_that_leaves_the_folder_is_outside() {
        let dir = tempfile::tempdir().unwrap();
        let themes = dir.path().join("themes");
        let private = dir.path().join("private");
        std::fs::create_dir_all(&themes).unwrap();
        std::fs::create_dir_all(&private).unwrap();
        std::fs::write(private.join("secret.txt"), b"secret").unwrap();
        let link = themes.join("link");
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(&private)
            .output();
        if !made.is_ok_and(|out| out.status.success()) {
            eprintln!("skip: could not make a junction");
            return;
        }
        let allowed = roots(&[&themes.to_string_lossy()]);
        let through = link.join("secret.txt");
        assert!(
            named_inside(&through.to_string_lossy(), &allowed),
            "by its text it is inside"
        );
        assert_eq!(
            locate(&through.to_string_lossy(), &allowed),
            Located::Outside
        );
        // Windows needs the junction gone before the folders can be removed.
        let _ = std::fs::remove_dir(&link);
    }

    /// A link inside a published folder is judged by what it points to.
    #[cfg(unix)]
    #[test]
    fn a_link_that_leaves_the_folder_is_outside() {
        let dir = tempfile::tempdir().unwrap();
        let themes = dir.path().join("themes");
        std::fs::create_dir_all(&themes).unwrap();
        std::fs::write(dir.path().join("secret.txt"), b"secret").unwrap();
        std::os::unix::fs::symlink(dir.path().join("secret.txt"), themes.join("link.json"))
            .unwrap();
        let allowed = roots(&[&themes.to_string_lossy()]);
        assert_eq!(
            locate(&themes.join("link.json").to_string_lossy(), &allowed),
            Located::Outside
        );
    }
}
