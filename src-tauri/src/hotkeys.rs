//! Global OS shortcuts for sound triggers (optional).

use serde::Deserialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

/// One sound trigger from the project settings: a key combination as the
/// frontend writes it (`Ctrl+Shift+K`, `F8`) and the id of the sound it plays.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSoundBinding {
    pub combo: String,
    pub sound_id: String,
}

fn to_accelerator(combo: &str) -> String {
    if let Some(rest) = combo.strip_prefix("Ctrl+") {
        format!("CommandOrControl+{rest}")
    } else {
        combo.to_string()
    }
}

/// Replaces the sound triggers registered with the operating system, so they
/// fire while another program has the focus.
///
/// Every global shortcut of the app is unregistered first. With `enabled`
/// false that is all. Otherwise each binding with a combo and a sound id is
/// registered; pressing it emits `global_sound_hotkey` with the sound id, and
/// the frontend plays the sound. A leading `Ctrl+` is registered as
/// `CommandOrControl+`.
///
/// A combination that cannot be registered (taken by another program, not a
/// valid shortcut) is left out and the others are still registered. The call
/// then fails with an error that names every one left out.
#[tauri::command]
pub fn set_global_sound_hotkeys(
    app: AppHandle,
    enabled: bool,
    bindings: Vec<GlobalSoundBinding>,
) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    if !enabled {
        return Ok(());
    }

    let mut failed = Vec::new();
    for b in bindings {
        if b.combo.trim().is_empty() || b.sound_id.trim().is_empty() {
            continue;
        }
        let accel = to_accelerator(b.combo.trim());
        let sound_id = b.sound_id.clone();
        let registered = gs.on_shortcut(accel.as_str(), move |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                let _ = app.emit("global_sound_hotkey", sound_id.clone());
            }
        });
        if let Err(e) = registered {
            failed.push(format!("{accel}: {e}"));
        }
    }
    if failed.is_empty() {
        Ok(())
    } else {
        Err(format!("Could not register {}", failed.join("; ")))
    }
}
