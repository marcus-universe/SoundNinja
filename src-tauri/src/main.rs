//! The desktop binary. The app itself is the library crate (`app`), so tests
//! and the binary link the same code.
//!
//! The attribute below keeps Windows from opening a console window next to a
//! release build.

#![cfg_attr(all(not(debug_assertions), target_os = "windows"), windows_subsystem = "windows")]

fn main() {
    app::run();
}
