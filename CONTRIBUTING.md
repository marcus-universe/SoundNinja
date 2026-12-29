# Contributing to Sound Ninja

Thanks for helping. This page says how to get a change in. How the app is put together is in [docs/development.md](./docs/development.md); how to build it is in [docs/build-from-source.md](./docs/build-from-source.md).

## Before you start

- **Bugs and small fixes:** open a pull request straight away.
- **Anything larger** (a feature, a new setting, a change to the project file): open an [issue](https://github.com/marcus-universe/SoundNinja/issues) first, so the work is not done twice and the direction is agreed before you write it.
- **Security problems:** not in a public issue. See [SECURITY.md](./SECURITY.md).

## Making a change

1. Branch off `Sound-Ninja-Tauri`, the default branch. Name the branch after what it does: `fix/audio-device-lost`, `feat/midi-triggers`.
2. Keep one pull request to one fix or feature.
3. Write commit messages as `type(scope): what changed`, for example `fix(project): keep the backup when a save fails`. Types in use: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `chore`, `ci`.
4. Run the checks below. CI runs the same ones.
5. In the pull request, say what you changed, why, and on which systems you tried it.

Contributions are licensed under [GPL-3.0](./LICENSE), like the rest of the project.

## Checks

Frontend, from the repository root:

```bash
npm run lint         # ESLint: errors fail, warnings do not
npm run typecheck    # vue-tsc over the whole app
npm test             # Vitest
npm run generate     # production build, then a check for import cycles between chunks
```

Backend, from `src-tauri/`:

```bash
cargo fmt --check
cargo clippy --locked -- -D clippy::redundant_clone -D clippy::needless_collect
cargo test --locked
cargo test --locked --features stems,speech
```

A few Rust tests play through the real output device. They are skipped unless the environment variable `RUN_SLOW_TESTS` is set; set it when you change playback or device handling, on a machine where a short sound may play.

Not every platform can be tested by everyone. Say in the pull request what you could not try. A change to audio routing has to be tried on Windows, where ASIO lives.

## Rules that are easy to miss

**Every text the user can read is translated.** A new label, tooltip, `aria-label`, dialog or error message goes into all six files in `i18n/locales/` (`en`, `de`, `es`, `fr`, `ja`, `zh-Hans`) in the same change. Use a translation tool for the languages you do not speak and say so in the pull request. `src/utils/locales.spec.ts` fails when a key is missing in one language, when placeholders differ, when code names a key that does not exist, and when a key is left that no code names. Labels of the native menu are also in `src-tauri/src/menu/mod.rs` and must equal `menu.*` in the JSON files; a Rust test compares them. The product is written "Sound Ninja", two words.

**Opening a project never changes it.** Loading reads; only a save writes, and a save is one transaction with a backup taken first. If your change touches `src-tauri/src/project.rs`, `src/utils/projectSession.ts`, `src/utils/db.ts` or the project store, read the "Project files" section of [docs/development.md](./docs/development.md) first, and add a test for the case you are handling.

**A Tauri command that touches the disk, a device or a codec is `async`** (`#[tauri::command(async)]`, or an `async fn`). A plain command runs on the main thread and freezes the window for as long as it takes. A new command is registered in the `invoke_handler` list in `src-tauri/src/lib.rs`. The web UI can only call commands named in its allow list (`src-tauri/src/webui/mod.rs`); think twice before adding one there, since those run on behalf of any device on the local network that has the token.

**No `unwrap()` or `expect()` on anything that can fail at run time.** Release builds abort on a panic, which takes unsaved work with it. Commands return `Result<T, String>`.

**The audio thread owns the output device.** Nothing else opens a stream or touches a player; other code sends it a message (`src-tauri/src/audio/playback.rs`). The frontend never decodes or plays audio.

**Large data does not cross the IPC bridge.** Write it to a file in Rust and hand the frontend a path (see `src-tauri/src/gifcache.rs`).

**The web views are not one browser.** The app runs in WebView2 on Windows, WKWebView on macOS and WebKitGTK on Linux, and they do not get new features at the same time. A web platform feature that is not Baseline "widely available" needs a feature check and a fallback that works; CSS anchor positioning, `focusgroup`, `closedby` and invoker commands must not carry a feature on their own.

**Styles live in `src/assets/scss/`.** Colours come from the theme's CSS variables (`var(--primary_color)`, `var(--color-bg)`), never from a fixed value, or a custom theme cannot reach them.

**Comments say why.** What the code does can be read from the code. Write down what cannot: the reason for an order, the bug a line prevents, the platform that needs the exception. Public Rust items and exported TypeScript get a doc comment.

## Dependencies

npm is the package manager; `package-lock.json` is the only lockfile. Add or update with `npm install <pkg>` and commit the lockfile. A new runtime dependency needs a reason in the pull request: the app is small on purpose. Licences must be compatible with GPL-3.0; `cargo deny` checks the Rust side (see [SECURITY.md](./SECURITY.md)).
