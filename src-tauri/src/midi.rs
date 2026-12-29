//! MIDI controllers as input: keys, pads and faders that play sounds and work
//! the player.
//!
//! This side only knows the device and passes on what it sends, as the event
//! `midi_message`. What a message does is decided in the frontend
//! (`useMidi`), next to the keyboard shortcuts.
//!
//! One device is open at a time. A thread looks for it every two seconds, so
//! that a controller plugged in later, or again, is picked up by itself. The
//! event `midi_device` says whenever it comes or goes.

use midir::{Ignore, MidiInput, MidiInputConnection, MidiInputPort};
use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

use crate::task::run_blocking;

const CLIENT: &str = "Sound Ninja";
const MESSAGE_EVENT: &str = "midi_message";
const DEVICE_EVENT: &str = "midi_device";
/// How often the device is looked for.
const LOOK_EVERY: Duration = Duration::from_secs(2);

/// One thing a controller said. Clock, SysEx and the like are not passed on.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct MidiMessage {
    /// `note`, `cc` (control change), `program` or `pitch` (pitch bend, which
    /// the faders of some controllers send).
    pub kind: &'static str,
    /// 1–16, as controllers and their manuals count.
    pub channel: u8,
    /// Note, controller or program. 0 for `pitch`.
    pub number: u8,
    /// 0–127. A released key is a `note` with 0.
    pub value: u8,
}

/// Reads the bytes of one message. None for what is not passed on, and for
/// anything cut short.
fn parse(bytes: &[u8]) -> Option<MidiMessage> {
    let (&status, data) = bytes.split_first()?;
    let at = |i: usize| data.get(i).map(|b| b & 0x7f);
    let (kind, number, value) = match status & 0xf0 {
        0x80 => ("note", at(0)?, 0),
        0x90 => ("note", at(0)?, at(1)?),
        0xb0 => ("cc", at(0)?, at(1)?),
        // A program change has no value; it happens, like a key press.
        0xc0 => ("program", at(0)?, 127),
        // 14 bits, the low seven first. The high ones are enough here.
        0xe0 => ("pitch", 0, at(1)?),
        _ => return None,
    };
    Some(MidiMessage {
        kind,
        channel: (status & 0x0f) + 1,
        number,
        value,
    })
}

/// The name of a port without the address ALSA puts behind it
/// (`Launchpad:Launchpad MIDI 1 24:0`): the numbers change with every
/// plugging in, and the device would not be found again.
fn stable_name(name: &str) -> &str {
    let Some((front, address)) = name.rsplit_once(' ') else {
        return name;
    };
    let is_address = address.split_once(':').is_some_and(|(client, port)| {
        let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
        digits(client) && digits(port)
    });
    if is_address {
        front
    } else {
        name
    }
}

/// Makes names that occur more than once (two of the same controller)
/// different: `Pad`, `Pad #2`.
fn number_twins(names: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::with_capacity(names.len());
    for (i, name) in names.iter().enumerate() {
        let before = names[..i].iter().filter(|n| *n == name).count();
        out.push(if before == 0 {
            name.clone()
        } else {
            format!("{name} #{}", before + 1)
        });
    }
    out
}

/// The ports there are now, with the names the frontend knows them by.
fn ports(input: &MidiInput) -> Vec<(String, MidiInputPort)> {
    let named: Vec<(String, MidiInputPort)> = input
        .ports()
        .into_iter()
        // A port that has just gone has no name any more.
        .filter_map(|port| Some((stable_name(&input.port_name(&port).ok()?).to_string(), port)))
        // The system's own loop, not a device.
        .filter(|(name, _)| !name.starts_with("Midi Through"))
        .collect();
    let (names, ports): (Vec<_>, Vec<_>) = named.into_iter().unzip();
    number_twins(names).into_iter().zip(ports).collect()
}

fn client() -> Result<MidiInput, String> {
    let mut input = MidiInput::new(CLIENT).map_err(|e| e.to_string())?;
    input.ignore(Ignore::All);
    Ok(input)
}

struct State {
    /// The device the user picked, connected or not.
    want: Option<String>,
    connection: Option<MidiInputConnection<()>>,
    /// Counts the picks. The thread of an older one sees that and ends.
    pick: u64,
}

static STATE: Mutex<State> = Mutex::new(State {
    want: None,
    connection: None,
    pick: 0,
});

#[derive(Clone, Serialize)]
struct DeviceState {
    name: String,
    connected: bool,
}

/// The MIDI inputs of this computer. Fails when the system has no MIDI at all.
#[tauri::command]
pub async fn midi_inputs() -> Result<Vec<String>, String> {
    run_blocking(|| {
        Ok(ports(&client()?)
            .into_iter()
            .map(|(name, _)| name)
            .collect())
    })
    .await
}

/// Whether the picked device is connected right now.
#[tauri::command(async)]
pub fn midi_connected() -> bool {
    STATE.lock().is_ok_and(|state| state.connection.is_some())
}

/// Opens the input with this name, in place of the one that was open; None
/// or an empty name only closes. Returns whether it is there. When it is not,
/// it is opened as soon as it appears.
#[tauri::command]
pub async fn midi_open(app: AppHandle, name: Option<String>) -> Result<bool, String> {
    run_blocking(move || {
        let want = name.filter(|name| !name.is_empty());
        let (old, pick) = {
            let mut state = STATE.lock().map_err(|e| e.to_string())?;
            state.want = want.clone();
            state.pick += 1;
            (state.connection.take(), state.pick)
        };
        // Closing waits for the driver's thread, which may be delivering a
        // message; not while the state is locked.
        drop(old);
        let Some(name) = want else { return Ok(false) };
        look(&app, &name, pick);
        std::thread::Builder::new()
            .name("midi-watch".into())
            .spawn(move || loop {
                std::thread::sleep(LOOK_EVERY);
                if !look(&app, &name, pick) {
                    return;
                }
            })
            .map_err(|e| e.to_string())?;
        Ok(midi_connected())
    })
    .await
}

/// Connects the device when it is there and lets go of it when it is not.
/// False once another device was picked.
fn look(app: &AppHandle, name: &str, pick: u64) -> bool {
    let current = || STATE.lock().ok().filter(|state| state.pick == pick);
    let Some(connected) = current().map(|state| state.connection.is_some()) else {
        return false;
    };
    // No MIDI on this system right now; it may come back.
    let Ok(input) = client() else { return true };
    let port = ports(&input)
        .into_iter()
        .find_map(|(found, port)| (found == name).then_some(port));
    let changed = match (connected, port) {
        (true, None) => {
            let old = current().and_then(|mut state| state.connection.take());
            drop(old);
            true
        }
        (false, Some(port)) => {
            let to = app.clone();
            let connection = input.connect(
                &port,
                "input",
                move |_, bytes, _| {
                    if let Some(message) = parse(bytes) {
                        let _ = to.emit(MESSAGE_EVENT, message);
                    }
                },
                (),
            );
            match connection {
                Ok(connection) => {
                    let Some(mut state) = current() else {
                        return false;
                    };
                    state.connection = Some(connection);
                    true
                }
                // In use by another program (Windows allows only one).
                Err(e) => {
                    eprintln!("[midi] {name} cannot be opened: {e}");
                    false
                }
            }
        }
        _ => false,
    };
    if changed {
        let _ = app.emit(
            DEVICE_EVENT,
            DeviceState {
                name: name.to_string(),
                connected: !connected,
            },
        );
    }
    true
}

/// Lets go of the device. For the end of the app.
pub fn close() {
    let old = STATE.lock().ok().and_then(|mut state| {
        state.want = None;
        state.pick += 1;
        state.connection.take()
    });
    drop(old);
}

#[cfg(test)]
mod tests {
    use super::{number_twins, parse, stable_name, MidiMessage};

    fn message(kind: &'static str, channel: u8, number: u8, value: u8) -> Option<MidiMessage> {
        Some(MidiMessage {
            kind,
            channel,
            number,
            value,
        })
    }

    #[test]
    fn messages_are_read_from_their_bytes() {
        assert_eq!(parse(&[0x90, 60, 100]), message("note", 1, 60, 100));
        assert_eq!(parse(&[0x9f, 36, 1]), message("note", 16, 36, 1));
        // A key can be released in two ways.
        assert_eq!(parse(&[0x80, 60, 64]), message("note", 1, 60, 0));
        assert_eq!(parse(&[0x90, 60, 0]), message("note", 1, 60, 0));
        assert_eq!(parse(&[0xb2, 7, 127]), message("cc", 3, 7, 127));
        assert_eq!(parse(&[0xc0, 5]), message("program", 1, 5, 127));
        assert_eq!(parse(&[0xe0, 0x7f, 0x40]), message("pitch", 1, 0, 0x40));
    }

    #[test]
    fn what_is_no_input_is_left_out() {
        // Clock, active sensing, SysEx, key pressure.
        for bytes in [
            &[0xf8][..],
            &[0xfe],
            &[0xf0, 1, 2, 0xf7],
            &[0xa0, 60, 1],
            &[0xd0, 3],
        ] {
            assert_eq!(parse(bytes), None, "{bytes:?}");
        }
        // Cut short, and data without a status.
        for bytes in [&[][..], &[0x90], &[0x90, 60], &[0xc0], &[60, 100]] {
            assert_eq!(parse(bytes), None, "{bytes:?}");
        }
    }

    #[test]
    fn a_device_keeps_its_name_when_it_is_plugged_in_again() {
        assert_eq!(
            stable_name("Launchpad:Launchpad MIDI 1 24:0"),
            "Launchpad:Launchpad MIDI 1"
        );
        assert_eq!(stable_name("nanoKONTROL2"), "nanoKONTROL2");
        assert_eq!(stable_name("Pad 12"), "Pad 12");
        assert_eq!(stable_name("Pad a:1"), "Pad a:1");
        assert_eq!(stable_name(""), "");
    }

    #[test]
    fn two_of_the_same_device_can_be_told_apart() {
        let names = ["Pad", "Keys", "Pad", "Pad"].map(String::from).to_vec();
        assert_eq!(number_twins(names), ["Pad", "Keys", "Pad #2", "Pad #3"]);
    }
}
