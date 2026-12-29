//! Routes of the Companion HTTP API (`/api/v1/…`) and its WebSocket.
//!
//! Clients are other programs on the local network (Bitfocus Companion,
//! scripts, pages in a browser), so every answer carries an open CORS header
//! and the token is accepted as a bearer header or as `?token=`. A command
//! only becomes a `remote_command` event for the frontend, which owns the
//! board and decides what plays.

use super::{
    bump_clients, emit_command, snapshot_state, state_json, Board, RemoteCtl, RemoteSound,
};
use crate::lan::SessionEnd;
use axum::{
    body::Body,
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path, Query, Request, State,
    },
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use std::sync::Arc;
use tokio::sync::oneshot;

#[derive(Clone)]
struct AppState {
    ctl: Arc<RemoteCtl>,
}

#[derive(Deserialize, Default)]
struct AuthQuery {
    token: Option<String>,
}

#[derive(Deserialize)]
struct TriggerBody {
    id: String,
}

#[derive(Deserialize, Default)]
struct StopBody {
    id: Option<String>,
}

#[derive(Deserialize)]
struct WsCmd {
    cmd: String,
    id: Option<String>,
}

/// The token may come as `Authorization: Bearer …` or as `?token=…`.
fn token_ok(headers: &HeaderMap, query: &AuthQuery, expected: &str) -> bool {
    let bearer = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|raw| {
            raw.strip_prefix("Bearer ")
                .or_else(|| raw.strip_prefix("bearer "))
        });
    [bearer, query.token.as_deref()]
        .into_iter()
        .flatten()
        .any(|got| crate::lan::token_matches(got, expected))
}

fn expected_token(ctl: &RemoteCtl) -> Option<String> {
    ctl.inner
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .token
        .clone()
}

fn require_auth(headers: &HeaderMap, query: &AuthQuery, ctl: &RemoteCtl) -> Result<(), StatusCode> {
    match expected_token(ctl) {
        None => Ok(()),
        Some(expected) if token_ok(headers, query, &expected) => Ok(()),
        Some(_) => Err(StatusCode::FORBIDDEN),
    }
}

async fn with_cors(req: Request, next: Next) -> Response {
    let star = HeaderValue::from_static("*");
    if req.method() == Method::OPTIONS {
        let mut res = Response::new(Body::empty());
        *res.status_mut() = StatusCode::NO_CONTENT;
        let h = res.headers_mut();
        h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, star);
        h.insert(
            header::ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static("GET, POST, OPTIONS"),
        );
        h.insert(
            header::ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static("Authorization, Content-Type"),
        );
        return res;
    }
    let mut res = next.run(req).await;
    res.headers_mut()
        .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, star);
    res
}

async fn info(State(state): State<AppState>) -> impl IntoResponse {
    let requires_token = expected_token(&state.ctl).is_some();
    Json(serde_json::json!({
        "app": "SoundNinja",
        "version": env!("CARGO_PKG_VERSION"),
        "protocol": 1,
        "requiresToken": requires_token,
    }))
}

async fn sounds(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<AuthQuery>,
) -> Result<Json<Vec<RemoteSound>>, StatusCode> {
    require_auth(&headers, &query, &state.ctl)?;
    Ok(Json(snapshot_state(&state.ctl).sounds))
}

async fn handle_state(
    State(st): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<AuthQuery>,
) -> Result<Json<Board>, StatusCode> {
    require_auth(&headers, &query, &st.ctl)?;
    Ok(Json(snapshot_state(&st.ctl)))
}

async fn trigger_post(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<AuthQuery>,
    Json(body): Json<TriggerBody>,
) -> Result<StatusCode, StatusCode> {
    require_auth(&headers, &query, &state.ctl)?;
    let id = body.id.trim().to_string();
    if id.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }
    emit_command(&state.ctl, "trigger", Some(id));
    Ok(StatusCode::NO_CONTENT)
}

async fn trigger_get(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<AuthQuery>,
    Path(id): Path<String>,
) -> Result<StatusCode, StatusCode> {
    require_auth(&headers, &query, &state.ctl)?;
    let id = id.trim().to_string();
    if id.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }
    emit_command(&state.ctl, "trigger", Some(id));
    Ok(StatusCode::NO_CONTENT)
}

async fn stop_post(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<AuthQuery>,
    body: Option<Json<StopBody>>,
) -> Result<StatusCode, StatusCode> {
    require_auth(&headers, &query, &state.ctl)?;
    let id = body.and_then(|Json(b)| b.id).and_then(|s| {
        let t = s.trim().to_string();
        if t.is_empty() {
            None
        } else {
            Some(t)
        }
    });
    emit_command(&state.ctl, "stop", id);
    Ok(StatusCode::NO_CONTENT)
}

async fn ws_upgrade(
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<AuthQuery>,
) -> Result<impl IntoResponse, StatusCode> {
    // Before the token is looked at, see `Sessions`.
    let session = state
        .ctl
        .sessions
        .join()
        .ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
    require_auth(&headers, &query, &state.ctl)?;
    Ok(ws.on_upgrade(move |socket| handle_socket(socket, state, session)))
}

async fn handle_socket(mut socket: WebSocket, state: AppState, mut session: SessionEnd) {
    bump_clients(&state.ctl, 1);
    // Subscribed before the board is read: a change in between would otherwise
    // reach neither the first message nor the bus of this client.
    let mut rx = state.ctl.bus.subscribe();
    let first = state_json(&snapshot_state(&state.ctl));
    let _ = socket.send(Message::Text(first.into())).await;

    loop {
        tokio::select! {
            _ = session.ended() => {
                let _ = socket.send(Message::Close(None)).await;
                break;
            }
            incoming = socket.recv() => {
                match incoming {
                    Some(Ok(Message::Text(text))) => {
                        if let Ok(cmd) = serde_json::from_str::<WsCmd>(&text) {
                            dispatch_ws_cmd(&state.ctl, cmd);
                        }
                    }
                    Some(Ok(Message::Ping(p))) => {
                        let _ = socket.send(Message::Pong(p)).await;
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Ok(_)) => {}
                    Some(Err(_)) => break,
                }
            }
            event = rx.recv() => {
                match event {
                    Ok(payload) => {
                        if socket.send(Message::Text(payload.into())).await.is_err() {
                            break;
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(_) => break,
                }
            }
        }
    }
    bump_clients(&state.ctl, -1);
}

fn dispatch_ws_cmd(ctl: &RemoteCtl, cmd: WsCmd) {
    match cmd.cmd.as_str() {
        "trigger" => {
            let id = cmd.id.and_then(|s| {
                let t = s.trim().to_string();
                if t.is_empty() {
                    None
                } else {
                    Some(t)
                }
            });
            if let Some(id) = id {
                emit_command(ctl, "trigger", Some(id));
            }
        }
        "stop" => {
            let id = cmd.id.and_then(|s| {
                let t = s.trim().to_string();
                if t.is_empty() {
                    None
                } else {
                    Some(t)
                }
            });
            emit_command(ctl, "stop", id);
        }
        _ => {}
    }
}

fn router(ctl: Arc<RemoteCtl>) -> Router {
    let state = AppState { ctl };
    Router::new()
        .route("/api/v1/info", get(info))
        .route("/api/v1/sounds", get(sounds))
        .route("/api/v1/state", get(handle_state))
        .route("/api/v1/trigger", post(trigger_post))
        .route("/api/v1/trigger/{id}", get(trigger_get))
        .route("/api/v1/stop", post(stop_post))
        .route("/api/v1/ws", get(ws_upgrade))
        .layer(middleware::from_fn(with_cors))
        .with_state(state)
}

/// Bind then spawn the axum server. Returns a readable error when the port is taken.
pub async fn spawn(
    ctl: Arc<RemoteCtl>,
    port: u16,
    shutdown_rx: oneshot::Receiver<()>,
) -> Result<(), String> {
    let listener = crate::lan::bind(port).await?;
    tauri::async_runtime::spawn(serve(listener, ctl, shutdown_rx));
    Ok(())
}

/// Serves the API on `listener` until `shutdown_rx` fires.
async fn serve(
    listener: tokio::net::TcpListener,
    ctl: Arc<RemoteCtl>,
    shutdown_rx: oneshot::Receiver<()>,
) {
    let _ = axum::serve(listener, router(ctl))
        .with_graceful_shutdown(async {
            let _ = shutdown_rx.await;
        })
        .await;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::remote::{publish, RemoteColor, RemoteGroup, RemoteTab};
    use futures_util::StreamExt;
    use std::time::Duration;
    use tokio_tungstenite::{connect_async, tungstenite};

    /// A server on a free port with `token` as its access token.
    async fn start(token: &str) -> (Arc<RemoteCtl>, u16, oneshot::Sender<()>) {
        let ctl = Arc::new(RemoteCtl::new());
        ctl.inner.lock().unwrap().token = Some(token.to_string());
        ctl.sessions.open();
        let listener = crate::lan::bind(0).await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let (stop, stopped) = oneshot::channel();
        tokio::spawn(serve(listener, Arc::clone(&ctl), stopped));
        (ctl, port, stop)
    }

    #[tokio::test]
    async fn websocket_needs_the_token() {
        let (_ctl, port, _stop) = start("abc234").await;
        let url = |token: &str| format!("ws://127.0.0.1:{port}/api/v1/ws?token={token}");
        assert!(connect_async(url("abc234")).await.is_ok());
        for wrong in ["abc235", "abc23", ""] {
            let refused = connect_async(url(wrong)).await.unwrap_err();
            let tungstenite::Error::Http(response) = refused else {
                panic!("expected an HTTP refusal, got {refused:?}");
            };
            assert_eq!(response.status(), StatusCode::FORBIDDEN, "token {wrong:?}");
        }
    }

    /// A renamed or recolored sound reaches a connected client by itself, and
    /// what the user has not set is missing instead of null.
    #[tokio::test]
    async fn changes_of_the_board_reach_open_websockets() {
        let board = |name: &str, color: Option<RemoteColor>| Board {
            sounds: vec![RemoteSound {
                id: "abcd1234".into(),
                name: name.into(),
                tabs: vec!["Show".into()],
                active: false,
                color,
            }],
            playing: vec![],
            tabs: vec![RemoteTab {
                name: "Show".into(),
                color: None,
                sounds: vec![],
                groups: vec![RemoteGroup {
                    name: "Intro".into(),
                    color: None,
                    sounds: vec!["abcd1234".into()],
                }],
            }],
        };
        let (ctl, port, _stop) = start("abc234").await;
        publish(&ctl, board("Horn", None));
        let url = format!("ws://127.0.0.1:{port}/api/v1/ws?token=abc234");
        let (mut socket, _) = connect_async(url).await.unwrap();
        let mut next = async || -> serde_json::Value {
            let message = socket.next().await.unwrap().unwrap();
            serde_json::from_str(message.to_text().unwrap()).unwrap()
        };

        let first = next().await;
        assert_eq!(first["type"], "state");
        assert_eq!(first["sounds"][0]["name"], "Horn");
        assert!(first["sounds"][0].get("color").is_none());
        assert_eq!(first["tabs"][0]["groups"][0]["sounds"][0], "abcd1234");

        let color = RemoteColor {
            bg: Some("#ff8800".into()),
            text: None,
            border: None,
        };
        publish(&ctl, board("Air horn", Some(color)));
        let second = next().await;
        assert_eq!(second["sounds"][0]["name"], "Air horn");
        assert_eq!(
            second["sounds"][0]["color"],
            serde_json::json!({ "bg": "#ff8800" })
        );
    }

    /// Switching the server off, or restarting it with another token, has to
    /// lock out the clients that are already connected as well.
    #[tokio::test]
    async fn stopping_the_server_closes_open_websockets() {
        let (ctl, port, stop) = start("abc234").await;
        let url = format!("ws://127.0.0.1:{port}/api/v1/ws?token=abc234");
        let (mut socket, _) = connect_async(url).await.unwrap();
        // The state the server sends first shows the connection is up.
        let first = socket.next().await.unwrap().unwrap();
        assert!(first.is_text());

        // What `stop_inner` does.
        let _ = stop.send(());
        ctl.sessions.end_all();

        let closed = tokio::time::timeout(Duration::from_secs(3), async {
            loop {
                match socket.next().await {
                    None | Some(Err(_)) | Some(Ok(tungstenite::Message::Close(_))) => break,
                    Some(Ok(_)) => {}
                }
            }
        })
        .await;
        assert!(
            closed.is_ok(),
            "the connection stayed open after the server stopped"
        );
    }
}
