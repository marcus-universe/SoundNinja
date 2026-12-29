//! HTTP + WebSocket remote-control server for Companion / HTTP clients.

mod netif;
mod server;

use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter};
use tokio::sync::{broadcast, oneshot};

/// The machine's IPv4 addresses that other devices on the network can reach,
/// primary one first. The settings build the address to connect to from them.
/// Empty when the machine has none.
#[tauri::command(async)]
pub fn get_local_ips() -> Vec<netif::LocalIpInfo> {
    netif::list_local_ips()
}

const BUS_CAP: usize = 64;
/// Port `remote_status` reports before the server was started for the first
/// time. The port actually used is the one passed to `remote_start`.
pub const DEFAULT_PORT: u16 = 7331;

/// One sound of the board as API clients see it: the id they trigger it by,
/// its name, the tabs it is on and whether it is playing (`active`). `color`
/// is there only when the user gave the button colors of its own. No file path
/// leaves the machine.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteSound {
    pub id: String,
    pub name: String,
    pub tabs: Vec<String>,
    pub active: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<RemoteColor>,
}

/// Colors the user set, as `#rrggbb`. What is not set is left out.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteColor {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bg: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub border: Option<String>,
}

/// One group of a tab with the ids of its sounds, in board order.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteGroup {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<RemoteColor>,
    pub sounds: Vec<String>,
}

/// One tab in the order of the tab bar, "All" first. `sounds` are the ids of
/// the sounds outside of any group, which the board shows before the groups.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteTab {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<RemoteColor>,
    pub sounds: Vec<String>,
    pub groups: Vec<RemoteGroup>,
}

/// Everything the API knows about the board. `playing` holds sound ids.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Board {
    sounds: Vec<RemoteSound>,
    playing: Vec<String>,
    tabs: Vec<RemoteTab>,
}

/// State of the API server as the frontend gets it. `clients` counts open
/// WebSocket connections only; plain HTTP requests are not counted.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteStatus {
    pub running: bool,
    pub port: u16,
    pub clients: usize,
}

/// Payload of the `remote_command` event, which is how a client's request
/// reaches the frontend. `action` is `trigger` (always with the id of a sound)
/// or `stop` (with an id for one sound, without for everything that plays).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteCommand {
    pub action: String,
    pub id: Option<String>,
}

#[derive(Debug, Default)]
struct RemoteInner {
    board: Board,
    token: Option<String>,
    port: u16,
    running: bool,
    clients: usize,
}

struct RemoteCtl {
    inner: Mutex<RemoteInner>,
    bus: broadcast::Sender<String>,
    /// Closes the clients' WebSockets when the server stops.
    sessions: crate::lan::Sessions,
    shutdown: Mutex<Option<oneshot::Sender<()>>>,
    app: Mutex<Option<AppHandle>>,
}

static REMOTE: OnceLock<Arc<RemoteCtl>> = OnceLock::new();

impl RemoteCtl {
    fn new() -> Self {
        let (bus, _) = broadcast::channel(BUS_CAP);
        Self {
            inner: Mutex::new(RemoteInner {
                port: DEFAULT_PORT,
                ..RemoteInner::default()
            }),
            bus,
            sessions: crate::lan::Sessions::new(),
            shutdown: Mutex::new(None),
            app: Mutex::new(None),
        }
    }
}

fn ctl() -> Arc<RemoteCtl> {
    REMOTE.get_or_init(|| Arc::new(RemoteCtl::new())).clone()
}

fn snapshot_state(ctl: &RemoteCtl) -> Board {
    let inner = ctl.inner.lock().unwrap_or_else(|e| e.into_inner());
    inner.board.clone()
}

fn state_json(board: &Board) -> String {
    serde_json::json!({
        "type": "state",
        "sounds": board.sounds,
        "playing": board.playing,
        "tabs": board.tabs,
    })
    .to_string()
}

/// Replaces the board and sends it to every WebSocket client.
fn publish(ctl: &RemoteCtl, board: Board) {
    let message = state_json(&board);
    ctl.inner.lock().unwrap_or_else(|e| e.into_inner()).board = board;
    let _ = ctl.bus.send(message);
}

fn emit_command(ctl: &RemoteCtl, action: &str, id: Option<String>) {
    let app = ctl.app.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if let Some(app) = app {
        let _ = app.emit(
            "remote_command",
            RemoteCommand {
                action: action.to_string(),
                id,
            },
        );
    }
}

fn bump_clients(ctl: &RemoteCtl, delta: isize) {
    let mut inner = ctl.inner.lock().unwrap_or_else(|e| e.into_inner());
    if delta < 0 {
        inner.clients = inner.clients.saturating_sub((-delta) as usize);
    } else {
        inner.clients = inner.clients.saturating_add(delta as usize);
    }
}

async fn stop_inner(handle: &RemoteCtl) {
    let tx = handle
        .shutdown
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take();
    if let Some(tx) = tx {
        let _ = tx.send(());
    }
    // Clients that are connected are disconnected too. Otherwise they could
    // keep triggering sounds with a token that may no longer be valid.
    handle.sessions.end_all();
    let mut inner = handle.inner.lock().unwrap_or_else(|e| e.into_inner());
    inner.running = false;
    inner.clients = 0;
}

/// Starts the API server on `port`, on every network interface, and returns
/// its status. A server that is already running is stopped first and its
/// WebSocket clients are disconnected, so this is also how the port or the
/// token is changed.
///
/// `token` empty or `None` means no token: anyone who can reach the port may
/// then read the board and trigger sounds.
///
/// Fails for port 0 and when the port cannot be bound, typically because
/// another program has it. The server is then not running.
#[tauri::command]
pub async fn remote_start(
    app: AppHandle,
    port: u16,
    token: Option<String>,
) -> Result<RemoteStatus, String> {
    if port == 0 {
        return Err("Port must be between 1 and 65535".into());
    }
    let handle = ctl();
    stop_inner(&handle).await;

    {
        let mut app_slot = handle.app.lock().unwrap_or_else(|e| e.into_inner());
        *app_slot = Some(app);
    }
    {
        let mut inner = handle.inner.lock().unwrap_or_else(|e| e.into_inner());
        inner.port = port;
        inner.token = token
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty());
        inner.running = false;
        inner.clients = 0;
    }

    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    {
        let mut slot = handle.shutdown.lock().unwrap_or_else(|e| e.into_inner());
        *slot = Some(shutdown_tx);
    }

    server::spawn(handle.clone(), port, shutdown_rx).await?;
    // Only now, with the new token in place: a client of the server that was
    // just stopped cannot get in with the old one.
    handle.sessions.open();

    {
        let mut inner = handle.inner.lock().unwrap_or_else(|e| e.into_inner());
        inner.running = true;
        inner.port = port;
    }
    Ok(status_now(&handle))
}

/// Stops the API server and closes the WebSockets of connected clients.
/// Returns the status afterwards. Never fails, also when nothing was running.
/// `shutdown` in `lib.rs` calls it as well.
#[tauri::command]
pub async fn remote_stop() -> Result<RemoteStatus, String> {
    let handle = ctl();
    stop_inner(&handle).await;
    Ok(status_now(&handle))
}

/// Whether the API server runs, on which port, and how many WebSocket clients
/// are connected right now.
#[tauri::command]
pub fn remote_status() -> RemoteStatus {
    status_now(&ctl())
}

fn status_now(handle: &RemoteCtl) -> RemoteStatus {
    let inner = handle.inner.lock().unwrap_or_else(|e| e.into_inner());
    RemoteStatus {
        running: inner.running,
        port: inner.port,
        clients: inner.clients,
    }
}

/// Replaces the board the API hands out (`sounds`, the ids in `playing`, and
/// `tabs` with their groups) and pushes it to every WebSocket client as a
/// `state` message. The frontend calls it while the remote API is enabled. The
/// server knows the board only from these calls: until the first one, clients
/// get empty lists.
#[tauri::command(async)]
pub fn remote_publish_state(
    sounds: Vec<RemoteSound>,
    playing: Vec<String>,
    tabs: Vec<RemoteTab>,
) -> Result<(), String> {
    publish(
        &ctl(),
        Board {
            sounds,
            playing,
            tabs,
        },
    );
    Ok(())
}
