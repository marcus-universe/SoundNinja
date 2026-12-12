//! What the two servers on the local network share: the web UI (`webui`)
//! and the HTTP API for Companion (`remote`).
//!
//! Both listen on a port the user picked, both let clients in by a token, and
//! both keep WebSocket connections open for as long as the client likes.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::watch;

/// Compares an access token without stopping at the first wrong character, so
/// the time a refusal takes says nothing about how much of a guess was right.
/// An empty token never matches.
pub(crate) fn token_matches(got: &str, expected: &str) -> bool {
    let a = got.trim().as_bytes();
    let b = expected.as_bytes();
    if a.len() != b.len() || a.is_empty() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Characters of a generated token: no `0/o`, `1/l/i`, which look alike when
/// a token is read off one screen and typed into another.
const TOKEN_ALPHABET: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";
const TOKEN_LEN: usize = 12;

/// A token nobody on the network can guess: the operating system's random
/// source, about 59 bits. (It used to be derived from the clock and the
/// process id, which someone who saw the app start could narrow down.)
pub(crate) fn random_token() -> Result<String, String> {
    // Bytes at or above this would make the first letters of the alphabet
    // more likely than the last ones; they are drawn again.
    let limit = (256 / TOKEN_ALPHABET.len() * TOKEN_ALPHABET.len()) as u8;
    let mut out = String::with_capacity(TOKEN_LEN);
    let mut pool = [0u8; 32];
    while out.len() < TOKEN_LEN {
        getrandom::fill(&mut pool)
            .map_err(|e| format!("No random source for the access token: {e}"))?;
        for byte in pool {
            if byte < limit && out.len() < TOKEN_LEN {
                out.push(TOKEN_ALPHABET[byte as usize % TOKEN_ALPHABET.len()] as char);
            }
        }
    }
    Ok(out)
}

/// How long [`bind`] keeps trying a port that is still taken.
const BIND_PATIENCE: Duration = Duration::from_millis(600);
const BIND_RETRY_EVERY: Duration = Duration::from_millis(40);

/// Listens on `port` on every interface.
///
/// A server that was told to stop gives its port back a moment later, not at
/// once. Restarting on the same port (new token, settings changed) therefore
/// tries again for a short while before it reports the port as taken.
pub(crate) async fn bind(port: u16) -> Result<TcpListener, String> {
    let started = std::time::Instant::now();
    loop {
        match TcpListener::bind(("0.0.0.0", port)).await {
            Ok(listener) => return Ok(listener),
            Err(e) if e.kind() == std::io::ErrorKind::AddrInUse => {
                if started.elapsed() >= BIND_PATIENCE {
                    return Err(format!("Port {port} is already in use"));
                }
                tokio::time::sleep(BIND_RETRY_EVERY).await;
            }
            Err(e) => return Err(e.to_string()),
        }
    }
}

/// The long-lived connections of a server: lets them in while it runs and
/// ends them when it stops.
///
/// Stopping the listener only keeps new clients out. A WebSocket that is
/// already open would go on receiving the board and sending commands: after
/// the user switched the server off, and after the token was changed to lock
/// someone out. Every connection holds what [`Sessions::join`] gave it and
/// closes when that fires.
///
/// A connection has to join before its token is checked. A stop that comes
/// while the connection is still being set up then either refuses it here or
/// ends it; joining later would leave a gap in which it sees neither.
pub(crate) struct Sessions {
    /// Whether the server takes connections at the moment.
    open: AtomicBool,
    generation: watch::Sender<u64>,
}

impl Sessions {
    /// Closed until [`Sessions::open`].
    pub(crate) fn new() -> Self {
        Self {
            open: AtomicBool::new(false),
            generation: watch::channel(0).0,
        }
    }

    /// The server is up, with the token it is going to check: connections are
    /// let in from here on.
    pub(crate) fn open(&self) {
        self.open.store(true, Ordering::Release);
    }

    /// Closes every connection let in so far and lets no more in.
    pub(crate) fn end_all(&self) {
        // In this order: a connection that still saw the server open has
        // subscribed before the count moves, so it is ended by it.
        self.open.store(false, Ordering::Release);
        self.generation.send_modify(|generation| *generation += 1);
    }

    /// For one connection that asks to be let in: `None` while the server is
    /// stopped. [`SessionEnd::ended`] resolves when the server stops.
    pub(crate) fn join(&self) -> Option<SessionEnd> {
        let generation = self.generation.subscribe();
        self.open
            .load(Ordering::Acquire)
            .then_some(SessionEnd { generation })
    }
}

/// What one open connection holds to learn that its server stopped. Handed out
/// by `Sessions::join`; the WebSocket loop of each server waits on
/// `SessionEnd::ended` next to its socket and closes when that resolves.
pub(crate) struct SessionEnd {
    generation: watch::Receiver<u64>,
}

impl SessionEnd {
    /// Resolves once, when the connection has to close. Also when the server
    /// state itself is gone, which only happens as the app shuts down.
    pub(crate) async fn ended(&mut self) {
        let _ = self.generation.changed().await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn generated_tokens_are_long_readable_and_differ() {
        let tokens: HashSet<String> = (0..200).map(|_| random_token().unwrap()).collect();
        assert_eq!(tokens.len(), 200);
        for token in &tokens {
            assert_eq!(token.len(), TOKEN_LEN);
            assert!(
                token.bytes().all(|b| TOKEN_ALPHABET.contains(&b)),
                "{token}"
            );
        }
    }

    #[test]
    fn token_must_match_exactly_and_is_never_empty() {
        assert!(token_matches("abc234", "abc234"));
        assert!(token_matches(" abc234\n", "abc234"));
        assert!(!token_matches("abc235", "abc234"));
        assert!(!token_matches("abc23", "abc234"));
        assert!(!token_matches("abc2345", "abc234"));
        assert!(!token_matches("", ""));
        assert!(!token_matches("  ", ""));
    }

    #[tokio::test]
    async fn a_port_given_back_a_moment_later_can_be_bound_again() {
        let first = bind(0).await.unwrap();
        let port = first.local_addr().unwrap().port();
        // The old server lets go of the port shortly after it was told to stop.
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(120)).await;
            drop(first);
        });
        let second = bind(port).await.unwrap();
        assert_eq!(second.local_addr().unwrap().port(), port);
    }

    #[tokio::test]
    async fn a_port_that_stays_taken_is_reported() {
        let taken = bind(0).await.unwrap();
        let port = taken.local_addr().unwrap().port();
        let refused = bind(port).await.unwrap_err();
        assert_eq!(refused, format!("Port {port} is already in use"));
    }

    #[tokio::test]
    async fn stopping_ends_the_connections_let_in_so_far_and_no_later_ones() {
        let sessions = Sessions::new();
        sessions.open();
        let mut early = sessions.join().expect("the server runs");
        sessions.end_all();
        tokio::time::timeout(Duration::from_secs(1), early.ended())
            .await
            .expect("a connection that was open when the server stopped stays open");

        // A client of the server started afterwards is not affected by that stop.
        sessions.open();
        let mut later = sessions.join().expect("the server runs again");
        let still_open = tokio::time::timeout(Duration::from_millis(80), later.ended()).await;
        assert!(still_open.is_err());
    }

    /// A connection whose request arrived while the server ran, and that only
    /// gets as far as asking after the stop, must not slip in: nothing would
    /// ever end it.
    #[test]
    fn nobody_is_let_in_while_the_server_is_stopped() {
        let sessions = Sessions::new();
        assert!(sessions.join().is_none(), "before the first start");
        sessions.open();
        assert!(sessions.join().is_some());
        sessions.end_all();
        assert!(sessions.join().is_none(), "after a stop");
    }
}
