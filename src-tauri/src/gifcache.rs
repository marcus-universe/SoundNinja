//! On-disk cache for GIF/image button backgrounds.
//!
//! The project database stays the single source of truth so projects remain
//! self-contained and export/import is unchanged. What changed is delivery: a
//! blob used to travel to the webview as base64 through `plugin:sql|select`
//! (over 10 MB for one animation) and was then decoded in JavaScript. Now Rust
//! decodes it once into a content-addressed file and the webview loads that
//! file natively through `convertFileSrc`.

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use serde::Serialize;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions, SqliteRow};
use sqlx::{AssertSqlSafe, Row};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

use crate::task::run_blocking;

/// File paths the webview can hand straight to `convertFileSrc`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GifCacheEntry {
    pub id: String,
    pub mime: String,
    /// Animated original.
    pub path: String,
    /// First-frame still shown while the button is idle. Equals `path` when the
    /// project has no separate poster.
    pub poster_path: String,
}

/// Folder of the image cache: `gif-cache` in the app's cache directory,
/// created when missing. `gif_cache_clear` deletes every file in it; images
/// that have to outlive that go to `library_dir`.
pub(crate) fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("gif-cache");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Persistent image store for projects saved without embedded images. Unlike
/// the cache it is never cleared: for those projects it holds the only copy.
pub(crate) fn library_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("gif-library");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Write one image (plus optional poster and mime marker) into `dir` using the
/// cache layout, so `hit_on_disk` finds it again.
pub(crate) fn store_files(
    dir: &Path,
    id: &str,
    mime: &str,
    data: &str,
    poster: Option<&str>,
) -> Result<GifCacheEntry, String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let anim = dir.join(format!("{id}.{}", extension_for(mime)));
    write_if_missing(&anim, data)?;
    let poster_path = match poster {
        Some(p) if !p.is_empty() => {
            let path = dir.join(format!("{id}.poster.png"));
            write_if_missing(&path, p)?;
            path
        }
        _ => anim.clone(),
    };
    // Marker so later lookups know the mime without touching the database.
    std::fs::write(dir.join(format!("{id}.mime")), mime).map_err(|e| e.to_string())?;
    Ok(GifCacheEntry {
        id: id.to_owned(),
        mime: mime.to_owned(),
        path: anim.to_string_lossy().into_owned(),
        poster_path: poster_path.to_string_lossy().into_owned(),
    })
}

/// File extension an image of this mime type is stored under. Anything that is
/// not WebP, PNG or JPEG, an empty mime included, is taken to be a GIF.
pub(crate) fn extension_for(mime: &str) -> &'static str {
    match mime {
        "image/webp" => "webp",
        "image/png" => "png",
        "image/jpeg" => "jpg",
        _ => "gif",
    }
}

/// Reject anything that is not a plain content hash before it reaches the
/// filesystem — ids come from the renderer.
pub(crate) fn is_content_hash(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn write_if_missing(path: &Path, base64_data: &str) -> Result<(), String> {
    if path.exists() {
        return Ok(());
    }
    let bytes = BASE64
        .decode(base64_data.as_bytes())
        .map_err(|e| format!("Corrupt image data: {e}"))?;
    // Write to a sibling first so a crash mid-write cannot leave a half file
    // that later looks like a valid cache hit.
    let tmp = path.with_extension("partial");
    std::fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::{extension_for, hit_on_disk, is_content_hash, read_blobs, store_files};
    use sqlx::sqlite::SqliteConnectOptions;
    use sqlx::{Connection, SqliteConnection};

    #[test]
    fn extension_for_maps_known_mimes() {
        assert_eq!(extension_for("image/png"), "png");
        assert_eq!(extension_for("image/webp"), "webp");
        assert_eq!(extension_for("image/unknown"), "gif");
    }

    /// A project file written by something else can hold rows this code never
    /// would: NULL where text is expected, or a binary blob.
    #[test]
    fn read_blobs_skips_bad_rows() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("p.sninja");
        let db_str = db.to_string_lossy().into_owned();
        tauri::async_runtime::block_on(async {
            let options = SqliteConnectOptions::new()
                .filename(&db)
                .create_if_missing(true);
            let mut conn = SqliteConnection::connect_with(&options).await.unwrap();
            for sql in [
                "CREATE TABLE gif_blobs (id, mime, data, poster)",
                "INSERT INTO gif_blobs VALUES ('good', 'image/png', 'AAAA', NULL)",
                "INSERT INTO gif_blobs VALUES ('nomime', NULL, 'AAAA', NULL)",
                "INSERT INTO gif_blobs VALUES ('nodata', 'image/png', NULL, NULL)",
                "INSERT INTO gif_blobs VALUES ('blobdata', 'image/png', x'00ff', NULL)",
                "INSERT INTO gif_blobs VALUES ('badposter', 'image/gif', 'AAAA', x'00ff')",
            ] {
                sqlx::query(sql).execute(&mut conn).await.unwrap();
            }
            conn.close().await.unwrap();
        });

        let wanted = ["good", "nomime", "nodata", "blobdata", "badposter"];
        let mut rows = read_blobs(&db_str, &wanted).unwrap();
        rows.sort_by(|a, b| a.id.cmp(&b.id));
        let ids: Vec<&str> = rows.iter().map(|r| r.id.as_str()).collect();
        // A missing mime is usable (falls back to GIF); missing or binary data is not.
        assert_eq!(ids, ["badposter", "good", "nomime"]);
        assert!(rows[0].poster.is_none());
        assert_eq!(rows[2].mime, "");
    }

    /// Invalid base64 fails that one image and leaves no partial file behind.
    #[test]
    fn store_files_rejects_corrupt_data_without_leftovers() {
        let dir = tempfile::tempdir().unwrap();
        assert!(store_files(dir.path(), "bad", "image/png", "***", None).is_err());
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);

        let entry = store_files(dir.path(), "ok", "image/png", "AAAA", None).unwrap();
        assert_eq!(entry.poster_path, entry.path);
        assert_eq!(
            hit_on_disk(dir.path(), "ok").map(|e| e.path),
            Some(entry.path)
        );
    }

    #[test]
    fn is_content_hash_rejects_path_chars() {
        assert!(!is_content_hash(""));
        assert!(!is_content_hash("../etc"));
        assert!(!is_content_hash("abc/def"));
        assert!(is_content_hash("abc-DEF_12"));
    }
}

/// Materialise the requested blobs as files and return their paths.
///
/// Ids already present on disk skip the database entirely, so repeated board
/// renders cost one `stat` per image instead of a multi-megabyte IPC round trip.
#[tauri::command]
pub async fn gif_cache_paths(
    app: AppHandle,
    project_db: String,
    ids: Vec<String>,
) -> Result<Vec<GifCacheEntry>, String> {
    run_blocking(move || resolve_paths(&app, &project_db, &ids)).await
}

fn resolve_paths(
    app: &AppHandle,
    project_db: &str,
    ids: &[String],
) -> Result<Vec<GifCacheEntry>, String> {
    let dir = cache_dir(app)?;
    let wanted: Vec<&String> = ids
        .iter()
        .filter(|id| is_content_hash(id))
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .collect();
    if wanted.is_empty() {
        return Ok(Vec::new());
    }

    let library = library_dir(app).ok();
    // A folder project keeps its images in `gifs` next to the project file.
    let beside = crate::foldersync::gifs_dir_of(project_db).filter(|dir| dir.is_dir());
    // `tauri.conf.json` opens only the cache to the webview. A folder that is
    // not opened here gives a button with a broken picture and no error.
    for dir in [&library, &beside].into_iter().flatten() {
        let _ = app.asset_protocol_scope().allow_directory(dir, false);
    }
    let mut out = Vec::with_capacity(wanted.len());
    let mut missing: Vec<&str> = Vec::new();
    for id in &wanted {
        let hit = hit_on_disk(&dir, id)
            .or_else(|| beside.as_deref().and_then(|lib| hit_on_disk(lib, id)))
            .or_else(|| library.as_deref().and_then(|lib| hit_on_disk(lib, id)));
        match hit {
            Some(entry) => out.push(entry),
            None => missing.push(id.as_str()),
        }
    }
    if missing.is_empty() {
        return Ok(out);
    }

    // A project without a `gif_blobs` table (or one mid-save) must not blank
    // the images that were already found on disk.
    let rows = match read_blobs(project_db, &missing) {
        Ok(rows) => rows,
        Err(e) if out.is_empty() => return Err(e),
        Err(_) => Vec::new(),
    };
    for row in rows {
        // One undecodable image leaves that button without a picture; it must
        // not take the rest of the board's images down with it.
        match store_files(&dir, &row.id, &row.mime, &row.data, row.poster.as_deref()) {
            Ok(entry) => out.push(entry),
            Err(e) => eprintln!("[gifcache] skipping image {}: {e}", row.id),
        }
    }
    Ok(out)
}

pub(crate) fn hit_on_disk(dir: &Path, id: &str) -> Option<GifCacheEntry> {
    let mime = std::fs::read_to_string(dir.join(format!("{id}.mime"))).ok()?;
    let anim = dir.join(format!("{id}.{}", extension_for(&mime)));
    if !anim.exists() {
        return None;
    }
    let poster = dir.join(format!("{id}.poster.png"));
    let poster_path = if poster.exists() {
        poster
    } else {
        anim.clone()
    };
    Some(GifCacheEntry {
        id: id.to_owned(),
        mime,
        path: anim.to_string_lossy().into_owned(),
        poster_path: poster_path.to_string_lossy().into_owned(),
    })
}

struct BlobRow {
    id: String,
    mime: String,
    data: String,
    poster: Option<String>,
}

/// Read the blobs directly from the project SQLite file. Read-only, and on its
/// own short-lived connection so it never contends with the plugin's pool.
fn read_blobs(project_db: &str, ids: &[&str]) -> Result<Vec<BlobRow>, String> {
    let options = SqliteConnectOptions::new()
        .filename(project_db)
        .read_only(true)
        .create_if_missing(false);

    tauri::async_runtime::block_on(async move {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .map_err(|e| format!("Cannot open '{project_db}': {e}"))?;

        let placeholders = vec!["?"; ids.len()].join(", ");
        let sql =
            format!("SELECT id, mime, data, poster FROM gif_blobs WHERE id IN ({placeholders})");
        // Only the number of `?` placeholders varies; the ids are bound, not spliced.
        let mut query = sqlx::query(AssertSqlSafe(sql));
        for id in ids {
            query = query.bind(*id);
        }
        let rows = query
            .fetch_all(&pool)
            .await
            .map_err(|e| format!("GIF lookup failed: {e}"))?;
        pool.close().await;

        Ok(rows.iter().filter_map(blob_row).collect())
    })
}

/// One row of `gif_blobs`, or `None` when it cannot be used. Project files
/// come from other machines and older versions, so a malformed row costs one
/// image instead of a panic (which, in a release build, ends the app).
///
/// SQLite hands a NULL back as an empty string, so "has no data" is checked
/// explicitly; an empty mime is fine and falls back to GIF. A bad poster only
/// loses the poster.
fn blob_row(row: &SqliteRow) -> Option<BlobRow> {
    let text = |column: &str| row.try_get::<String, _>(column).ok();
    Some(BlobRow {
        id: text("id").filter(|id| !id.is_empty())?,
        mime: text("mime")?,
        data: text("data").filter(|data| !data.is_empty())?,
        poster: text("poster").filter(|poster| !poster.is_empty()),
    })
}

/// Seed the cache straight after a new image is stored, so the button shows it
/// without a database round trip.
#[tauri::command]
pub async fn gif_cache_put(
    app: AppHandle,
    id: String,
    mime: String,
    data: String,
    poster: Option<String>,
) -> Result<GifCacheEntry, String> {
    run_blocking(move || {
        if !is_content_hash(&id) {
            return Err("Invalid image id".into());
        }
        store_files(&cache_dir(&app)?, &id, &mime, &data, poster.as_deref())
    })
    .await
}

/// Drop every cached file. The project database keeps the originals, so this is
/// always safe — the next render simply re-extracts what it needs.
#[tauri::command(async)]
pub fn gif_cache_clear(app: AppHandle) -> Result<(), String> {
    let dir = cache_dir(&app)?;
    for entry in std::fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .flatten()
    {
        let _ = std::fs::remove_file(entry.path());
    }
    Ok(())
}
