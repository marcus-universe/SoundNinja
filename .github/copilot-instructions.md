# Sound Ninja – GitHub Copilot Instructions

## Project overview

**Sound Ninja** is an open-source, cross-platform soundboard for the desktop, built with **Tauri v2** (Rust backend) and **Nuxt 4 / Vue 3** (TypeScript / SCSS frontend). The goals: maximum customizability, a modern UI, minimal resource usage and efficient sound organization, for live streaming, podcasting and chatting with friends.

The documents that are kept up to date, and win over this file where they differ:

- [docs/development.md](../docs/development.md): how the app is put together (windows, project files, audio, local network, themes, tests).
- [CONTRIBUTING.md](../CONTRIBUTING.md): checks to run and rules that are easy to miss.
- [AGENTS.md](../AGENTS.md): i18n rules and the browser support policy.

---

## Tech stack

| Layer       | Technology                                                                 |
| ----------- | -------------------------------------------------------------------------- |
| Frontend    | [Nuxt 4](https://nuxt.com/) as a static SPA (`ssr: false`), [Vue 3](https://vuejs.org/) Composition API |
| State       | [Pinia](https://pinia.vuejs.org/) (auto-imported stores)                   |
| Persistence | One [SQLite](https://www.sqlite.org/) file per project (`project.sninja`), written by the backend (`sqlx`); app-wide settings in `app-config.db` |
| Styling     | [SCSS](https://sass-lang.com/) in `src/assets/scss/`                       |
| i18n        | [@nuxtjs/i18n](https://i18n.nuxtjs.org/) (`en`/`de`/`es`/`fr`/`ja`/`zh-Hans`, strategy `no_prefix`) |
| Audio       | [rodio](https://github.com/RustAudio/rodio) + [symphonia](https://github.com/pdeljanov/Symphonia) + [cpal](https://github.com/RustAudio/cpal) (Rust backend) |
| Network     | [axum](https://github.com/tokio-rs/axum): Companion HTTP API and web UI on the local network |
| Desktop     | [Tauri v2](https://tauri.app/): Rust backend, platform web view            |
| Utilities   | [SortableJS](https://sortablejs.github.io/Sortable/)                       |
| Checks      | ESLint, vue-tsc, Vitest; `cargo fmt`, clippy, `cargo test`                 |

---

## Repository structure

```
src/                        # Frontend
  app.vue                   # Root component: shows the interface, or a notice when the app is not behind the page
  components/AppShell.vue   # The interface: decides which kind of window this is and starts it
  pages/                    # index (the board), record-editor, theme-creator, playing-list
  components/
    Assets/                 # Icons, Splash, TitleBar
    Popups/                 # Dialogs and overlays; Popups/Settings/ holds the settings tabs
    Section/                # NavBar, Tabs, SoundContainer, SoundButton, PlayerBar
    UI/                     # Shared controls (UIButton, UICheckbox, UISelect, ContextMenu …)
  composables/              # Parts of the main window: start-up, hotkeys, theme, remote control
  stores/
    project.ts              # The board: sounds, tabs, separators, tags, project settings, undo/redo
    app.ts                  # What is open on screen (overlays, search, context menu)
    appSettings.ts          # App-wide settings (paths, language, audio devices, hotkeys)
    projectActivity.ts      # What is happening to the project, for the UI to show
  utils/                    # Everything without a template; specs sit next to the code
  plugins/remoteMirror.ts   # Sends store actions from the web UI to the desktop
  assets/scss/              # All styles

i18n/locales/               # en, de, es, fr, ja, zh-Hans

src-tauri/                  # Backend
  src/
    lib.rs                  # Builds the app; the invoke_handler list names every command
    project.rs              # The project file: read, save in one transaction, backup, restore
    audio/                  # Decode, cache, playback thread, recording, editing, stems
    remote/, webui/, lan.rs # The two servers on the local network
    menu/, toolwin.rs, hotkeys.rs   # Native menu, secondary windows, global hotkeys
    fsx.rs, paths.rs, soundboard.rs # File access, data locations, ZIP export/import
  capabilities/default.json # Tauri v2 permissions
  tauri.conf.json
  Cargo.toml
```

---

## Architecture and key rules

### Frontend ↔ backend
- The frontend calls Rust through Tauri commands: `invoke()` from `@tauri-apps/api/core`. The backend answers with events (`listen`).
- A new command is `#[tauri::command]` and is registered in the `invoke_handler` list in `src-tauri/src/lib.rs`.
- Tauri runs a `#[tauri::command]` on the main thread unless it is `async` or `#[tauri::command(async)]`. Anything touching the filesystem, a device or a codec must be one of those.
- Large binary payloads never cross IPC. Write them to a file in Rust and hand the frontend a path for `convertFileSrc`: see `src-tauri/src/gifcache.rs` and `src/utils/gifCache.ts`.
- The web UI can call only the commands in its allow list (`src-tauri/src/webui/mod.rs`).

### Project files
- Opening a project never writes to it. A save is one transaction with a backup taken first.
- Every operation on the project (open, save, save as, discard, import) goes through the queue in `src/utils/projectSession.ts`. Do not read or write a project file around it.
- A save writes a copy of the board taken in one synchronous step, never the live board.
- Details and the reasons: "Project files" in `docs/development.md`.

### State
- Pinia stores in `src/stores/` (option stores, auto-imported).
- Projects and themes are stored portable-first: next to the executable when writable, else in app-data (`src-tauri/src/paths.rs`).

### Styling
- Use **SCSS**. Styles live in `src/assets/scss/`; do not add `<style>` blocks to components.
- Theme values are CSS custom properties with SCSS fallbacks, e.g. `var(--color-bg, #{$color-bg})`. Do not hardcode theme colors.

### Audio
- Playback is Rust-only (`src-tauri/src/audio/`). The frontend never decodes or plays audio.
- One audio thread owns the output stream and all players; other code sends it an `AudioMsg`.
- Decoded PCM is cached (`audio/pcm.rs`) in the output device's sample rate and channel layout. Files too large for the cache play through the progressive pump (`audio/stream.rs`).
- Windows always compiles ASIO (Windows target features of `cpal`/`rodio`, not a crate-wide feature). It needs the Steinberg SDK and libclang (`npm run setup:asio`).

---

## Coding conventions

### TypeScript / Vue
- `<script setup>` with the Composition API; `lang="ts"` for new components.
- Component names in PascalCase (`SoundContainer.vue`). Props and emits are declared.
- Logic that can be tested goes into `src/utils/` with a spec next to it; components stay thin.

### Rust
- `snake_case` for functions and variables, `PascalCase` for types.
- No `.unwrap()` or `.expect()` on anything that can fail at run time: release builds abort on panic. Commands return `Result<T, String>`.
- Format with `cargo fmt`.

### General
- Comments say why, not what. Public Rust items and exported TypeScript get a doc comment.
- No unused imports or dead code.
- Before committing: `npm run lint`, `npm run typecheck`, `npm test`; in `src-tauri/`: `cargo fmt --check`, `cargo clippy`, `cargo test`.

---

## Development commands

```bash
npm ci                    # install exactly what package-lock.json says
npm run tauri:serve       # the app with hot reload
npm run tauri:build       # release build
npm run lint && npm run typecheck && npm test
cd src-tauri && cargo fmt && cargo clippy && cargo test
```

---

## Contribution guidelines

1. Branch off `Sound-Ninja-Tauri` (the default branch).
2. Use clear branch names: `feat/tab-system`, `fix/audio-crash`.
3. Changes to audio routing must be tried on Windows.
4. Open an issue before significant work. Templates: [bug report](./ISSUE_TEMPLATE/bug_report.md), [feature request](./ISSUE_TEMPLATE/feature_request.md).
5. One feature or fix per pull request.
6. Do not commit build output, Cargo target directories or personal config files.

Planned features are tracked on the [project board](https://github.com/users/marcus-universe/projects/1/views/1); check it before starting one.

---

## i18n conventions

Supported locales: **en, de, es, fr, ja, zh-Hans**. Default is English.

- Every new user-facing string (labels, tooltips, `aria-label`, dialogs, errors) goes into **all six** files in `i18n/locales/` in the same change.
- Keys: nested camelCase (`settings.main.stopOnRetrigger`). ICU placeholders: `{count}`, `{name}`, `{latest}`, `{current}`, `{model}`, `{size}`, `{version}`, `{path}`, `{error}`.
- Two translation surfaces:
  1. Vue UI via `$t()` / `useI18n()` and the JSON locale files
  2. Native menu labels in `src-tauri/src/menu/mod.rs` (`labels_for()`); they equal `menu.*` in the JSON, and a Rust test checks it
- Product name in text: "Sound Ninja" (two words).
- `src/utils/locales.spec.ts` fails on a key missing in one locale, a placeholder mismatch, a key named in code that does not exist, and a key no code names.
- Installer language: the welcome page of the NSIS installer writes `HKCU\Software\com.soundninja.dev\DefaultLanguage`. It is applied on first launch only when `app-config.db` has no locale. Linux / fallback: in-app first-run picker. The installer's own texts are in `src-tauri/installer/strings.nsh`, in the same six languages.

---

## Resources

- [Tauri v2 docs](https://tauri.app/start/)
- [Nuxt 4 docs](https://nuxt.com/docs)
- [Vue 3 docs](https://vuejs.org/guide/introduction.html)
- [Pinia docs](https://pinia.vuejs.org/)
- [rodio](https://docs.rs/rodio), [cpal](https://docs.rs/cpal), [rayon](https://docs.rs/rayon)

Respond terse like smart caveman. All technical substance stay. Only fluff die.

Rules:
- Drop: articles (a/an/the), filler (just/really/basically), pleasantries, hedging
- Fragments OK. Short synonyms. Technical terms exact. Code unchanged.
- Pattern: [thing] [action] [reason]. [next step].
- Not: "Sure! I'd be happy to help you with that."
- Yes: "Bug in auth middleware. Fix:"

Switch level: /caveman lite|full|ultra|wenyan
Stop: "stop caveman" or "normal mode"

Auto-Clarity: drop caveman for security warnings, irreversible actions, user confused. Resume after.

Boundaries: code/commits/PRs written normal.
