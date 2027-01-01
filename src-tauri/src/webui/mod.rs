//! LAN web UI. Serves the SoundNinja SPA and mirrors the desktop board.
//! Audio stays on the host machine. The Companion HTTP API in `remote` is untouched.

mod patch;
mod paths;
mod server;

use paths::{Located, Root};
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter};
use tokio::sync::{broadcast, oneshot};

pub(crate) use crate::lan::token_matches;
use crate::lan::{random_token, Sessions};

const BUS_CAP: usize = 256;
/// Port `webui_status` reports before the server was started for the first
/// time. The port actually used is the one passed to `webui_start`.
pub const DEFAULT_PORT: u16 = 7332;

/// State of the web UI server as the frontend gets it. `clients` counts open
/// WebSocket connections. `token` is the access token in force, which the
/// server generated itself when `webui_start` was given none; it is empty
/// until the first start.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebuiStatus {
    pub running: bool,
    pub port: u16,
    pub clients: usize,
    pub token: String,
}

struct RpcWait {
    tx: oneshot::Sender<Result<Value, String>>,
}

struct WebuiInner {
    port: u16,
    token: String,
    running: bool,
    clients: usize,
    seq: u64,
    /// Full board snapshot. `Null` until the desktop host publishes one.
    state: Value,
    theme: Value,
    /// Folders the file route may serve images and fonts from: themes, fonts
    /// and wherever the open project's GIFs and posters are.
    allow: Vec<Root>,
    /// Folders the file commands may read and list: themes and fonts only.
    /// The image folders above can be anywhere (a GIF may sit in the user's
    /// downloads), and these commands read any kind of file.
    rpc_roots: Vec<Root>,
    dev_origin: Option<String>,
}

/// Everything the web UI server shares with the commands that control it:
/// port and token, the mirrored board and theme, the folders files may be
/// served from, the channel that carries messages to the browsers, and the
/// requests from browsers the desktop has not answered yet.
///
/// The app has one, created on first use (`ctl`). Tests build their own.
pub(crate) struct WebuiCtl {
    inner: Mutex<WebuiInner>,
    bus: broadcast::Sender<Arc<str>>,
    /// Closes the browsers' connections when the server stops.
    pub(crate) sessions: Sessions,
    shutdown: Mutex<Option<oneshot::Sender<()>>>,
    app: Mutex<Option<AppHandle>>,
    rpc: Mutex<std::collections::HashMap<u64, RpcWait>>,
    /// The id the next command from a browser is handed to the desktop under.
    next_rpc: AtomicU64,
}

static WEBUI: OnceLock<Arc<WebuiCtl>> = OnceLock::new();

impl WebuiCtl {
    pub(crate) fn new() -> Self {
        let (bus, _) = broadcast::channel(BUS_CAP);
        Self {
            inner: Mutex::new(WebuiInner {
                port: DEFAULT_PORT,
                token: String::new(),
                running: false,
                clients: 0,
                seq: 0,
                state: Value::Null,
                theme: Value::Null,
                allow: Vec::new(),
                rpc_roots: Vec::new(),
                dev_origin: None,
            }),
            bus,
            sessions: Sessions::new(),
            shutdown: Mutex::new(None),
            app: Mutex::new(None),
            rpc: Mutex::new(std::collections::HashMap::new()),
            next_rpc: AtomicU64::new(1),
        }
    }

    /// A running server's state for tests: access token and published
    /// folders preset.
    #[cfg(test)]
    pub(crate) fn for_test(token: &str, published: &[&std::path::Path]) -> Arc<Self> {
        let ctl = Self::new();
        {
            let mut inner = lock(&ctl.inner);
            inner.token = token.to_string();
            let folders: Vec<Value> = published
                .iter()
                .map(|dir| Value::from(dir.to_string_lossy()))
                .collect();
            merge_prefixes(&mut inner, &folders);
        }
        ctl.sessions.open();
        Arc::new(ctl)
    }

    /// Replaces the mirrored board, as the desktop does when it publishes.
    #[cfg(test)]
    pub(crate) fn set_state_for_test(&self, state: Value) {
        lock(&self.inner).state = state;
    }
}

fn ctl() -> Arc<WebuiCtl> {
    WEBUI.get_or_init(|| Arc::new(WebuiCtl::new())).clone()
}

fn lock(inner: &Mutex<WebuiInner>) -> std::sync::MutexGuard<'_, WebuiInner> {
    inner.lock().unwrap_or_else(|e| e.into_inner())
}

fn dev_origin(app: &AppHandle) -> Option<String> {
    #[cfg(debug_assertions)]
    {
        app.config()
            .build
            .dev_url
            .as_ref()
            .map(|u| u.as_str().trim_end_matches('/').to_string())
    }
    #[cfg(not(debug_assertions))]
    {
        let _ = app;
        None
    }
}

fn bump_clients(ctl: &WebuiCtl, delta: isize) {
    let mut inner = lock(&ctl.inner);
    if delta < 0 {
        inner.clients = inner.clients.saturating_sub((-delta) as usize);
    } else {
        inner.clients = inner.clients.saturating_add(delta as usize);
    }
}

fn broadcast(ctl: &WebuiCtl, payload: String) {
    let _ = ctl.bus.send(Arc::from(payload));
}

fn snapshot_message(inner: &WebuiInner) -> String {
    serde_json::json!({
        "type": "snapshot",
        "seq": inner.seq,
        "state": inner.state,
        "theme": inner.theme,
    })
    .to_string()
}

/// The access token a request has to present, read anew for every request so
/// a restart with another token takes effect at once. Empty before the first
/// start; `token_matches` accepts nothing against an empty token.
pub(crate) fn current_token(ctl: &WebuiCtl) -> String {
    lock(&ctl.inner).token.clone()
}

/// The whole mirrored board and theme as one `snapshot` message (JSON text).
/// A browser gets it as the first message after connecting, and again when
/// it fell so far behind on the bus that patches were dropped.
pub(crate) fn take_snapshot(ctl: &WebuiCtl) -> String {
    snapshot_message(&lock(&ctl.inner))
}

/// A receiver for everything `webui_publish` sends to the browsers from now
/// on. The bus holds `BUS_CAP` messages; a receiver that falls further behind
/// gets `Lagged` and has to start over from `take_snapshot`.
pub(crate) fn subscribe(ctl: &WebuiCtl) -> broadcast::Receiver<Arc<str>> {
    ctl.bus.subscribe()
}

/// The app handle stored by `webui_start`, `None` before the first start. The
/// server needs it to read the embedded frontend assets and to emit events.
pub(crate) fn app_handle(ctl: &WebuiCtl) -> Option<AppHandle> {
    ctl.app.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// Origin of the frontend dev server (`devUrl` of the Tauri config, without
/// a trailing slash) when this is a debug build that has one. The server then
/// fetches pages from there instead of the embedded assets. Always `None` in
/// release builds.
pub(crate) fn dev_origin_now(ctl: &WebuiCtl) -> Option<String> {
    lock(&ctl.inner).dev_origin.clone()
}

/// Adds `delta` (+1 on connect, -1 on disconnect) to the number of connected
/// browsers that `webui_status` reports. Never goes below zero.
pub(crate) fn note_client(ctl: &WebuiCtl, delta: isize) {
    bump_clients(ctl, delta);
}

/// Where `raw` leads, judged against `roots`. The file system is only asked
/// once the path is known to be named inside one of them, and then off the
/// async workers: a slow disk or share must not hold up the other clients.
async fn locate(raw: &str, roots: Vec<Root>) -> Located {
    if !paths::named_inside(raw, &roots) {
        return Located::Outside;
    }
    let raw = raw.to_owned();
    tokio::task::spawn_blocking(move || paths::locate(&raw, &roots))
        .await
        .unwrap_or(Located::Outside)
}

/// The file the file route may serve for `raw`: inside a published folder,
/// and an image or a font. Audio and databases never match.
pub(crate) async fn file_allowed(ctl: &WebuiCtl, raw: &str) -> Option<PathBuf> {
    let roots = lock(&ctl.inner).allow.clone();
    let Located::Inside(file) = locate(raw, roots).await else {
        return None;
    };
    let ext = file
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    const OK: &[&str] = &[
        "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg", "woff", "woff2", "ttf", "otf",
    ];
    OK.contains(&ext.as_str()).then_some(file)
}

/// What the path argument of a command has to be.
enum PathRule {
    /// The command takes no path, or one that is only compared, never opened.
    Free,
    /// A file that exists inside the themes or fonts folder.
    File(&'static str),
    /// A folder inside the themes or fonts folder. One that is not there is
    /// let through: the desktop answers that with an empty list.
    Folder(&'static str),
    /// The path of a sound on the board, exactly as the board has it.
    Sound(&'static str),
}

fn path_rule(cmd: &str) -> PathRule {
    match cmd {
        "read_text_file_abs" | "read_file_base64_abs" => PathRule::File("path"),
        "list_dir_files_abs" => PathRule::Folder("dir"),
        "play_sound" | "get_sound_duration" => PathRule::Sound("soundPath"),
        "get_file_waveform" | "get_file_waveform_peaks" | "is_sound_pumping" => {
            PathRule::Sound("path")
        }
        _ => PathRule::Free,
    }
}

/// Whether the board the desktop published has a sound with this path.
fn board_has_sound(state: &Value, path: &str) -> bool {
    state
        .pointer("/config/files")
        .and_then(Value::as_array)
        .is_some_and(|files| {
            files
                .iter()
                .any(|file| file.get("path").and_then(Value::as_str) == Some(path))
        })
}

/// Whether the path a command from a browser carries is one the browser has
/// any business with. Without this a browser could have the desktop open any
/// file on the machine, or any address on the network, by naming it.
///
/// File commands stay inside the themes and fonts folders, judged by where
/// the path leads (see [`paths`]). Commands that play or measure a sound take
/// only the sounds of the board.
pub(crate) async fn rpc_path_allowed(ctl: &WebuiCtl, cmd: &str, args: &Value) -> bool {
    let rule = path_rule(cmd);
    let field = match rule {
        PathRule::Free => return true,
        PathRule::File(field) | PathRule::Folder(field) | PathRule::Sound(field) => field,
    };
    let Some(raw) = args.get(field).and_then(Value::as_str) else {
        return false;
    };
    if let PathRule::Sound(_) = rule {
        // `play_sound` with `active` set stops the sound of that path and
        // opens nothing. It has to work for whatever is playing, also a
        // sound that was taken off the board in the meantime.
        let stops =
            cmd == "play_sound" && args.get("active").and_then(Value::as_bool) == Some(true);
        return stops || board_has_sound(&lock(&ctl.inner).state, raw);
    }
    let roots = lock(&ctl.inner).rpc_roots.clone();
    match locate(raw, roots).await {
        Located::Inside(_) => true,
        Located::Missing => matches!(rule, PathRule::Folder(_)),
        Located::Outside => false,
    }
}

fn add_root(roots: &mut Vec<Root>, root: Root) {
    if !roots.iter().any(|known| known.same_as(&root)) {
        roots.push(root);
    }
}

/// Folders the desktop publishes as such: themes and fonts.
fn merge_prefixes(inner: &mut WebuiInner, prefixes: &[Value]) {
    for root in prefixes
        .iter()
        .filter_map(Value::as_str)
        .filter_map(Root::new)
    {
        add_root(&mut inner.allow, root.clone());
        add_root(&mut inner.rpc_roots, root);
    }
}

/// Image files of the open project: the folders they are in may be served
/// from, by the file route only.
fn merge_prefixes_from_paths(inner: &mut WebuiInner, files: impl Iterator<Item = PathBuf>) {
    for file in files {
        let folder = file.parent().unwrap_or(&file);
        if let Some(root) = Root::new(&folder.to_string_lossy()) {
            add_root(&mut inner.allow, root);
        }
    }
}

/// Hands a message from a browser to the desktop frontend as a `webui_in`
/// event; the main window runs it (`startWebuiHost` in `src/utils/webuiHost.ts`).
/// The caller has checked that an action or command is allowed; play and
/// stop are passed on as they come. Dropped
/// without a trace when no app handle is stored yet.
pub(crate) fn emit_in(ctl: &WebuiCtl, msg: Value) {
    let app = app_handle(ctl);
    if let Some(app) = app {
        let _ = app.emit("webui_in", msg);
    }
}

/// What `begin_rpc` hands out: the desktop's answer to one command, once it
/// is there.
pub(crate) type RpcAnswer = oneshot::Receiver<Result<Value, String>>;

/// Makes room for the answer to one command from a browser. Returns the id to
/// hand the command to the desktop under and where its answer will arrive.
///
/// The id is the server's own. Every browser numbers its calls from 1, so
/// with two of them connected a browser's number says nothing about whose
/// call an answer belongs to. Call this before the command goes out
/// (`emit_in`): an answer that comes back first would find nobody waiting.
pub(crate) fn begin_rpc(ctl: &WebuiCtl) -> (u64, RpcAnswer) {
    let id = ctl.next_rpc.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = oneshot::channel();
    let mut map = ctl.rpc.lock().unwrap_or_else(|e| e.into_inner());
    map.insert(id, RpcWait { tx });
    (id, rx)
}

/// Waits for the desktop's answer to the command `begin_rpc` registered as
/// `id`, which arrives through `webui_reply`. Gives up after 20 seconds with
/// "Desktop did not answer" and forgets the request.
pub(crate) async fn wait_rpc(ctl: &WebuiCtl, id: u64, answer: RpcAnswer) -> Result<Value, String> {
    match tokio::time::timeout(std::time::Duration::from_secs(20), answer).await {
        Ok(Ok(result)) => result,
        Ok(Err(_)) => Err("Desktop closed the request".into()),
        Err(_) => {
            let mut map = ctl.rpc.lock().unwrap_or_else(|e| e.into_inner());
            map.remove(&id);
            Err("Desktop did not answer".into())
        }
    }
}

fn status_now(handle: &WebuiCtl) -> WebuiStatus {
    let inner = lock(&handle.inner);
    WebuiStatus {
        running: inner.running,
        port: inner.port,
        clients: inner.clients,
        token: inner.token.clone(),
    }
}

async fn stop_inner(handle: &WebuiCtl) {
    let tx = handle
        .shutdown
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take();
    if let Some(tx) = tx {
        let _ = tx.send(());
    }
    // Browsers that are connected are disconnected too, and none is let in
    // until the server runs again. Otherwise they would keep controlling the
    // board with a token that may no longer be valid.
    handle.sessions.end_all();
    let mut inner = lock(&handle.inner);
    inner.running = false;
    inner.clients = 0;
}

/// Starts the web UI server on `port`, on every network interface, and
/// returns its status. A server that is already running is stopped first and
/// its browsers are disconnected, so this is also how the port or the token is
/// changed.
///
/// Unlike the Companion API there is always a token: with `token` empty or
/// `None` a random one is generated. The frontend takes it from the returned
/// status and saves it in its settings.
///
/// Fails for port 0, when the port cannot be bound, and when the system has
/// no random source for a token. The server is then not running.
#[tauri::command]
pub async fn webui_start(
    app: AppHandle,
    port: u16,
    token: Option<String>,
) -> Result<WebuiStatus, String> {
    if port == 0 {
        return Err("Port must be between 1 and 65535".into());
    }
    let handle = ctl();
    stop_inner(&handle).await;

    let token = match token
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
    {
        Some(token) => token,
        None => random_token()?,
    };
    let origin = dev_origin(&app);
    {
        let mut slot = handle.app.lock().unwrap_or_else(|e| e.into_inner());
        *slot = Some(app);
    }
    {
        let mut inner = lock(&handle.inner);
        inner.port = port;
        inner.token = token;
        inner.running = false;
        inner.clients = 0;
        inner.dev_origin = origin;
    }

    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    {
        let mut slot = handle.shutdown.lock().unwrap_or_else(|e| e.into_inner());
        *slot = Some(shutdown_tx);
    }

    server::spawn(handle.clone(), port, shutdown_rx).await?;
    // Only now, with the new token in place: a browser of the server that was
    // just stopped cannot get in with the old one.
    handle.sessions.open();
    {
        let mut inner = lock(&handle.inner);
        inner.running = true;
        inner.port = port;
    }
    Ok(status_now(&handle))
}

/// Stops the web UI server and disconnects every browser. Returns the status
/// afterwards. Never fails, also when nothing was running. The mirrored board
/// and the published folders are kept for the next start.
#[tauri::command]
pub async fn webui_stop() -> Result<WebuiStatus, String> {
    let handle = ctl();
    stop_inner(&handle).await;
    Ok(status_now(&handle))
}

/// Whether the web UI server runs, on which port, with which token, and how
/// many browsers are connected right now.
#[tauri::command]
pub fn webui_status() -> WebuiStatus {
    status_now(&ctl())
}

/// A QR code for `url` as SVG markup, at least 240 × 240 with a quiet zone.
/// The settings show it so another device can open the web UI by scanning.
/// Fails when the trimmed URL is empty or longer than 2048 bytes (both are
/// reported as "URL is empty") and when no code can be built from it.
#[tauri::command]
pub fn webui_qr_svg(url: String) -> Result<String, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err("URL is empty".into());
    }
    let code = qrcode::QrCode::new(trimmed.as_bytes()).map_err(|e| e.to_string())?;
    let svg = code
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(240, 240)
        .quiet_zone(true)
        .build();
    Ok(svg)
}

/// The desktop frontend's answer to the command a browser sent under `id`;
/// wakes the matching `wait_rpc`. A non-empty `error` makes the browser's call
/// fail with that text, otherwise it gets `result` (`null` when absent). An
/// answer nobody waits for any more (timed out, unknown id) is dropped.
#[tauri::command]
pub fn webui_reply(id: u64, result: Option<Value>, error: Option<String>) {
    answer_rpc(&ctl(), id, result, error);
}

fn answer_rpc(handle: &WebuiCtl, id: u64, result: Option<Value>, error: Option<String>) {
    let wait = {
        let mut map = handle.rpc.lock().unwrap_or_else(|e| e.into_inner());
        map.remove(&id)
    };
    if let Some(wait) = wait {
        let out = match error {
            Some(err) if !err.is_empty() => Err(err),
            _ => Ok(result.unwrap_or(Value::Null)),
        };
        let _ = wait.tx.send(out);
    }
}

/// Host → browsers. `kind` is snapshot | patch | theme | event | allow | host.
#[tauri::command]
pub fn webui_publish(kind: String, payload: Value) -> Result<(), String> {
    let handle = ctl();
    let kind = kind.as_str();
    let mut message = None;
    {
        let mut inner = lock(&handle.inner);
        match kind {
            "snapshot" => {
                inner.state = payload;
                inner.seq = inner.seq.saturating_add(1);
                message = Some(snapshot_message(&inner));
            }
            "patch" => {
                let ops = payload
                    .get("ops")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();
                if inner.state.is_null() {
                    inner.state = Value::Object(serde_json::Map::new());
                }
                patch::apply_ops(&mut inner.state, &ops);
                inner.seq = inner.seq.saturating_add(1);
                message = Some(
                    serde_json::json!({
                        "type": "patch",
                        "seq": inner.seq,
                        "ops": ops,
                    })
                    .to_string(),
                );
            }
            "theme" => {
                inner.theme = payload.clone();
                message = Some(
                    serde_json::json!({
                        "type": "theme",
                        "theme": payload,
                    })
                    .to_string(),
                );
            }
            "event" => {
                let name = payload.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let body = payload.get("payload").cloned().unwrap_or(Value::Null);
                message = Some(
                    serde_json::json!({
                        "type": "event",
                        "name": name,
                        "payload": body,
                    })
                    .to_string(),
                );
            }
            "allow" => {
                if let Some(list) = payload.get("prefixes").and_then(|v| v.as_array()) {
                    merge_prefixes(&mut inner, list);
                }
                if let Some(list) = payload.get("files").and_then(|v| v.as_array()) {
                    let paths = list.iter().filter_map(|v| v.as_str().map(PathBuf::from));
                    merge_prefixes_from_paths(&mut inner, paths);
                }
            }
            "host" => {
                let up = payload.get("up").and_then(|v| v.as_bool()).unwrap_or(false);
                let ty = if up { "hostUp" } else { "hostDown" };
                message = Some(serde_json::json!({ "type": ty }).to_string());
            }
            _ => return Err(format!("Unknown publish kind {kind}")),
        }
    }
    if let Some(message) = message {
        broadcast(&handle, message);
    }
    Ok(())
}

/// Commands a browser may ask the desktop to run. Everything else is rejected
/// in the server before it reaches the host webview.
pub(crate) fn rpc_allowed(cmd: &str) -> bool {
    matches!(
        cmd,
        "play_sound"
            | "pause_sound"
            | "resume_sound"
            | "pause_all"
            | "resume_all"
            | "stop_all"
            | "set_sound_volume"
            | "set_output_volume"
            | "set_input_volume"
            | "seek_playing"
            | "set_playing_loop"
            | "get_playing_sounds"
            | "get_sound_duration"
            | "get_file_waveform_peaks"
            | "get_file_waveform"
            | "is_sound_pumping"
            | "get_audio_hosts"
            | "get_out_devices"
            | "get_out_devices_host"
            | "get_loopback_devices"
            | "get_asio_device_channels"
            | "set_asio_channel_map"
            | "set_cache_config"
            | "get_cache_stats"
            | "clear_sound_cache"
            | "gif_cache_paths"
            | "get_system_fonts"
            | "read_text_file_abs"
            | "read_file_base64_abs"
            | "list_dir_files_abs"
            | "plugin:os|platform"
            | "plugin:os|version"
            | "plugin:os|arch"
            | "plugin:os|locale"
    )
}

/// Store actions a browser may have the desktop run: `store` is the Pinia
/// store (`project` or `appSettings`), `name` one of its actions.
/// Everything else is dropped in the server without an answer.
///
/// The list is what makes the board editable from a browser, and what keeps
/// the rest out: opening, saving and importing projects and the settings of
/// the two servers are not on it. An action added to a store is not reachable
/// from the web UI until it is listed here.
pub(crate) fn action_allowed(store: &str, name: &str) -> bool {
    match store {
        "project" => matches!(
            name,
            "renameSound"
                | "renameSounds"
                | "setSoundVolume"
                | "setSoundLoop"
                | "setSoundLoopByPath"
                | "setSoundGif"
                | "toggleSoundTab"
                | "setSoundColorMany"
                | "setSoundTabsMany"
                | "removeSoundsMany"
                | "reorderSounds"
                | "addTab"
                | "removeTab"
                | "renameTab"
                | "setTabColor"
                | "reorderTabs"
                | "addSeparator"
                | "removeSeparator"
                | "setSeparatorPosition"
                | "updateSeparator"
                | "setGroupsCollapsed"
                | "moveSoundsToGroup"
                | "setTabButtonAlign"
                | "applyBoardLayout"
                | "placeSounds"
                | "resetPlacement"
                | "setTheme"
                | "setCustomCss"
                | "setOutSource"
                | "setStopOnRetrigger"
                | "setOverlapSounds"
                | "setCacheConfig"
                | "setOutputVolume"
                | "setOutputHost"
                | "setAsioChannels"
                | "setUniformButtonHeight"
                | "setAllowReorder"
                | "setGifPlayOnHover"
                | "setPreloadGifs"
                | "setSetting"
                | "setThemeColors"
                | "addTag"
                | "removeTag"
                | "updateTag"
                | "toggleSoundTag"
                | "persistSelectedTagIds"
                | "persistSelectedFileTypes"
                | "setSortMode"
                | "setActiveSound"
                | "ReturnStatusAll"
                | "undo"
                | "redo"
        ),
        "appSettings" => matches!(
            name,
            "setNavbarSide"
                | "setNavbarTooltips"
                | "setShowTagBadges"
                | "setGifTitleChip"
                | "setBasicButtonColors"
                | "setOutputSource"
                | "setOutputHost"
                | "setOutputVolume"
                | "setInputSource"
                | "setInputHost"
                | "setInputVolume"
                | "setAsioOutputChannels"
                | "setAsioInputChannels"
                | "setAsioChannels"
                | "setHotkeys"
                | "setAppHotkey"
                | "setSoundTriggersGlobal"
                | "setTitlebarMode"
                | "setHideTitlebar"
                | "setCheckUpdatesOnStart"
        ),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    use std::path::Path;

    fn ctl_allowing(dirs: &[&Path]) -> Arc<WebuiCtl> {
        WebuiCtl::for_test("", dirs)
    }

    #[test]
    fn a_browser_edits_the_board_and_opens_no_project() {
        for name in [
            "renameSounds",
            "setSoundVolume",
            "setSoundLoop",
            "setSoundGif",
            "toggleSoundTab",
            "toggleSoundTag",
            "setSoundColorMany",
            "removeSoundsMany",
            "placeSounds",
            "resetPlacement",
        ] {
            assert!(action_allowed("project", name), "{name}");
        }
        for name in ["openProject", "saveAs", "importConfig"] {
            assert!(!action_allowed("project", name), "{name}");
        }
        assert!(!action_allowed("app", "renameSounds"));
    }

    fn arg(field: &str, path: &Path) -> Value {
        serde_json::json!({ field: path.to_string_lossy() })
    }

    #[tokio::test]
    async fn each_call_waits_under_its_own_id_and_gets_its_own_answer() {
        let ctl = ctl_allowing(&[]);
        // Both browsers would have sent their call as number 1.
        let (first, first_answer) = begin_rpc(&ctl);
        let (second, second_answer) = begin_rpc(&ctl);
        assert_ne!(first, second);

        answer_rpc(
            &ctl,
            second,
            Some(serde_json::json!("for the second")),
            None,
        );
        answer_rpc(&ctl, first, None, Some("first failed".into()));

        assert_eq!(
            wait_rpc(&ctl, first, first_answer).await,
            Err("first failed".into())
        );
        assert_eq!(
            wait_rpc(&ctl, second, second_answer).await,
            Ok(serde_json::json!("for the second"))
        );
        assert!(ctl.rpc.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn an_answer_that_is_there_before_anyone_waits_is_kept() {
        let ctl = ctl_allowing(&[]);
        let (id, answer) = begin_rpc(&ctl);
        answer_rpc(&ctl, id, None, None);
        assert_eq!(wait_rpc(&ctl, id, answer).await, Ok(Value::Null));
        // Nobody waits under this id any more: a second answer goes nowhere.
        answer_rpc(&ctl, id, Some(serde_json::json!(1)), None);
    }

    #[tokio::test]
    async fn file_commands_stay_inside_published_folders() {
        let root = tempfile::tempdir().unwrap();
        let themes = root.path().join("themes");
        std::fs::create_dir_all(themes.join("dark")).unwrap();
        std::fs::write(themes.join("dark").join("theme.json"), b"{}").unwrap();
        std::fs::write(root.path().join("secret.txt"), b"secret").unwrap();
        let ctl = ctl_allowing(&[&themes]);

        let inside = themes.join("dark").join("theme.json");
        assert!(rpc_path_allowed(&ctl, "read_text_file_abs", &arg("path", &inside)).await);
        assert!(rpc_path_allowed(&ctl, "read_file_base64_abs", &arg("path", &inside)).await);
        assert!(
            rpc_path_allowed(
                &ctl,
                "list_dir_files_abs",
                &arg("dir", &themes.join("dark"))
            )
            .await
        );

        // Starts inside the folder, ends outside of it.
        let climbing = themes.join("..").join("secret.txt");
        assert!(!rpc_path_allowed(&ctl, "read_text_file_abs", &arg("path", &climbing)).await);
        assert!(!rpc_path_allowed(&ctl, "read_file_base64_abs", &arg("path", &climbing)).await);
        assert!(!rpc_path_allowed(&ctl, "list_dir_files_abs", &arg("dir", root.path())).await);
        // Nothing there, the wrong argument, no argument at all.
        let none = themes.join("none.json");
        assert!(!rpc_path_allowed(&ctl, "read_text_file_abs", &arg("path", &none)).await);
        assert!(!rpc_path_allowed(&ctl, "read_text_file_abs", &arg("dir", &themes)).await);
        assert!(!rpc_path_allowed(&ctl, "list_dir_files_abs", &serde_json::json!({})).await);
        // Commands that take no path are not this check's business.
        assert!(rpc_path_allowed(&ctl, "stop_all", &serde_json::json!({})).await);
    }

    /// The desktop answers a folder that is not there with an empty list; a
    /// fonts folder nobody created yet is the usual case.
    #[tokio::test]
    async fn a_folder_that_is_not_there_yet_may_be_listed_but_not_read() {
        let root = tempfile::tempdir().unwrap();
        let themes = root.path().join("themes");
        let ctl = ctl_allowing(&[&themes]);
        let fonts = themes.join("fonts");
        assert!(rpc_path_allowed(&ctl, "list_dir_files_abs", &arg("dir", &fonts)).await);
        assert!(!rpc_path_allowed(&ctl, "read_text_file_abs", &arg("path", &fonts)).await);
        // Not there and not inside: refused all the same.
        let elsewhere = root.path().join("elsewhere");
        assert!(!rpc_path_allowed(&ctl, "list_dir_files_abs", &arg("dir", &elsewhere)).await);
    }

    #[tokio::test]
    async fn nothing_is_readable_before_the_desktop_published_a_folder() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("theme.json");
        std::fs::write(&file, b"{}").unwrap();
        let ctl = ctl_allowing(&[]);
        assert!(!rpc_path_allowed(&ctl, "read_text_file_abs", &arg("path", &file)).await);
    }

    /// The folders of the board's images are for the file route, which only
    /// serves images and fonts. The file commands read anything.
    #[tokio::test]
    async fn image_folders_are_served_from_but_not_read_by_file_commands() {
        let root = tempfile::tempdir().unwrap();
        let downloads = root.path().join("downloads");
        std::fs::create_dir_all(&downloads).unwrap();
        let gif = downloads.join("cat.gif");
        let notes = downloads.join("notes.txt");
        std::fs::write(&gif, b"GIF89a").unwrap();
        std::fs::write(&notes, b"private").unwrap();
        let ctl = ctl_allowing(&[]);
        merge_prefixes_from_paths(&mut lock(&ctl.inner), [gif.clone()].into_iter());

        assert!(file_allowed(&ctl, &gif.to_string_lossy()).await.is_some());
        assert!(
            file_allowed(&ctl, &notes.to_string_lossy()).await.is_none(),
            "not an image"
        );
        assert!(!rpc_path_allowed(&ctl, "read_text_file_abs", &arg("path", &notes)).await);
        assert!(!rpc_path_allowed(&ctl, "read_file_base64_abs", &arg("path", &gif)).await);
        assert!(!rpc_path_allowed(&ctl, "list_dir_files_abs", &arg("dir", &downloads)).await);
    }

    /// Playing or measuring a file opens it. A browser gets that for the
    /// sounds of the board and for nothing else it can name.
    #[tokio::test]
    async fn sound_commands_take_only_sounds_of_the_board() {
        let ctl = ctl_allowing(&[]);
        ctl.set_state_for_test(serde_json::json!({
            "config": { "files": [{ "path": "D:/sounds/airhorn.wav" }, { "name": "no path" }] },
        }));
        let on_board = "D:/sounds/airhorn.wav";
        for (cmd, field) in [
            ("play_sound", "soundPath"),
            ("get_sound_duration", "soundPath"),
            ("get_file_waveform", "path"),
            ("get_file_waveform_peaks", "path"),
            ("is_sound_pumping", "path"),
        ] {
            let allowed =
                rpc_path_allowed(&ctl, cmd, &serde_json::json!({ field: on_board })).await;
            assert!(allowed, "{cmd}");
            for foreign in [
                r"\\evil-host\share\x.wav",
                "D:/sounds/other.wav",
                "D:/sounds/AIRHORN.wav",
                "",
            ] {
                let args = serde_json::json!({ field: foreign });
                assert!(!rpc_path_allowed(&ctl, cmd, &args).await, "{cmd} {foreign}");
            }
            assert!(
                !rpc_path_allowed(&ctl, cmd, &serde_json::json!({})).await,
                "{cmd} without a path"
            );
        }
        // Stopping and the like only compare the path with what plays.
        let args = serde_json::json!({ "soundPath": "anything" });
        assert!(rpc_path_allowed(&ctl, "pause_sound", &args).await);
        // `play_sound` asked to stop: also for a sound no longer on the board.
        let stop = serde_json::json!({ "soundPath": "D:/sounds/removed.wav", "active": true });
        assert!(rpc_path_allowed(&ctl, "play_sound", &stop).await);
        for not_a_stop in [
            serde_json::json!(false),
            serde_json::json!("true"),
            serde_json::json!(1),
        ] {
            let play =
                serde_json::json!({ "soundPath": "D:/sounds/removed.wav", "active": not_a_stop });
            assert!(!rpc_path_allowed(&ctl, "play_sound", &play).await, "{play}");
        }
        // The flag means nothing to the commands that always open the file.
        let measure = serde_json::json!({ "path": "D:/sounds/removed.wav", "active": true });
        assert!(!rpc_path_allowed(&ctl, "get_file_waveform", &measure).await);
    }

    #[tokio::test]
    async fn no_sound_can_be_named_before_the_desktop_published_the_board() {
        let ctl = ctl_allowing(&[]);
        let args = serde_json::json!({ "soundPath": "D:/sounds/airhorn.wav" });
        assert!(!rpc_path_allowed(&ctl, "play_sound", &args).await);
    }
}
