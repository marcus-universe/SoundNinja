# Development

How to set up, and how the app is put together. Compiling for each system, including Windows ASIO and the Steinberg SDK, is in [build-from-source.md](./build-from-source.md). How to get a change merged is in [CONTRIBUTING.md](../CONTRIBUTING.md).

## Setup

You need [Node.js](https://nodejs.org/) 26 LTS with npm, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) (Rust stable, the platform's web view). Node 22 (22.22.3 or later) and Node 24 (24.15 or later) also work; Node 23 and 25 do not, because Nuxt and Vitest refuse them.

```bash
npm ci        # exact versions from package-lock.json
```

npm is the package manager of record: `package-lock.json` is the only lockfile, and CI installs with `npm ci`. Use `npm install <pkg>` when you add or upgrade a dependency so the lockfile stays in step. Running scripts through another runner (`bun run …`) works, but do not commit a second lockfile.

| Command | What it does |
|---|---|
| `npm run tauri:serve` | The app with hot reload. On Linux: `npm run tauri:serve:linux`. |
| `npm run tauri:serve:stems` | The same with stem separation compiled in. Needs a one-time model download, see [stems-model.md](./stems-model.md). |
| `npm run dev` | The frontend alone in a browser, without the backend. Useful for layout work only: nothing that plays, saves or opens works there. |
| `npm run tauri:build` | A release build with installers. |
| `npm run lint`, `npm run typecheck`, `npm test` | The frontend checks. |
| `npm run generate` | Production build of the frontend, then a check that no chunk imports itself in a circle. |
| `cargo test`, `cargo clippy`, `cargo fmt` in `src-tauri/` | The backend checks. |

A debug build keeps its projects and themes next to the executable (`src-tauri/target/debug/projects`), so it does not touch the projects of an installed Sound Ninja. Its settings (`app-config.db`) are shared with an installed copy that has the same app identifier.

## The parts

Sound Ninja is a [Tauri 2](https://tauri.app/) app: a Rust process that owns the files, the audio device and the network, and a web view that draws the interface with [Nuxt 4](https://nuxt.com/) (Vue 3, [Pinia](https://pinia.vuejs.org/), SCSS). The web view is a static single-page app; there is no server-side rendering.

```
src/                      the interface
  app.vue                 root component: shows the interface, or a notice when the app is not behind the page
  components/AppShell.vue the interface: decides which kind of window this is and starts it
  pages/                  index (the board), record-editor, theme-creator, playing-list
  components/             Section (board, navbar, tabs, player), Popups (dialogs, settings), UI (controls)
  composables/            the parts of the main window: start-up, hotkeys, theme, remote control
  stores/                 project (the board), app (what is open on screen), appSettings, projectActivity
  utils/                  everything without a template; nearly every file has a spec next to it
  plugins/remoteMirror.ts sends store actions from the web UI to the desktop
  assets/scss/            all styles
i18n/locales/             en, de, es, fr, ja, zh-Hans
src-tauri/src/            the backend
  lib.rs                  builds the app, lists every command the interface may call
  audio/                  decode, cache, play, record, edit, separate stems
  project.rs              the project file
  soundboard.rs, fsx.rs, paths.rs   export/import as ZIP, file access, where data lives
  remote/, webui/, lan.rs the two servers on the local network
  menu/, toolwin.rs, hotkeys.rs     native menu, secondary windows, global hotkeys
```

The interface calls the backend with `invoke('command_name', …)` and hears from it through events (`listen`). A command exists for the interface only when it is in the `invoke_handler` list in `src-tauri/src/lib.rs`.

### Three kinds of window, one bundle

Every window loads the same bundle, and `src/components/AppShell.vue` decides what it is:

- **The main window** owns the project, the menu, the hotkeys and the servers.
- **Tool windows** (Record Editor, Theme Creator, Now Playing) have no project open. They ask the main window for what they need and hand results back, all through events. They are created in Rust (`src-tauri/src/toolwin.rs`), because on Windows a window built from JavaScript gets a web view that never comes alive.
- **The web UI** is the same bundle served to a browser on the local network. There is no backend behind `invoke` there; `src/utils/runtime.ts` (`isRemote`) tells the two apart, and `src/utils/webuiHost.ts` carries state and commands over a WebSocket.

On Windows and Linux the title bar with its menu is drawn in HTML by default (`src/components/Assets/TitleBar.vue`); macOS keeps the native one. Both menus emit the same `menu_*` events, so there is one place that handles them (`src/app.vue`).

### Opened in a browser

The address of the dev server (`http://127.0.0.1:3000`) in an ordinary browser shows a notice and nothing else. The interface calls the Rust side for everything, and outside the app's window there is nothing to call: `hasHost` in `src/utils/runtime.ts` is false there, and `src/app.vue` does not start the interface. Nuxt prints the errors of every page that has the dev server open in the terminal of `tauri:serve`, so a tab left open would otherwise fill it with errors that are not the app's.

## Project files

A project is one SQLite file, `project.sninja`, in a folder of its own, with its backups (`.bak`) next to it. Sounds are referenced by path, unless the user chose to store them inside the file.

The rules, and where they are kept:

- **Opening never writes.** `loadProject` reads through a read-only connection. A file from an older version is understood as it is; it is brought up to date by the first save, in the same transaction as that save.
- **A save is one transaction**, with a backup of the file as it was taken first (`src-tauri/src/project.rs`, `commit_with`). Either the whole board lands or nothing does.
- **The board on screen is never saved directly.** A save takes a copy in one synchronous step and writes that (`src/stores/project.ts`), so an edit made while the save runs cannot end up half in the file.
- **One thing at a time.** Opening, saving, discarding and importing queue up in `src/utils/projectSession.ts`. At most one save runs and one more waits; an autosave that fires while another project is being opened saves whatever is open afterwards, under its own path.
- **A file changed by someone else is not overwritten.** Before a save commits, the file's stamp (size, modification time, SQLite change counter) is compared with the one from the last read. If it differs, the save is refused and the user is asked: overwrite, save as a copy, or reload.
- **A backup replaces a file only when the file is damaged**, and only after asking. A file that is merely locked or unreadable is reported and left alone. The damaged file is kept under another name.
- **Closing waits.** The window does not go while there are unsaved changes or a save is running (`src/utils/closeGuard.ts`).

What is happening to the project is shown from one place: `src/stores/projectActivity.ts` listens to the session and to the backend's `project_progress` events and decides what is worth showing (a save under 400 ms shows nothing, an open shows a dialog with its phase).

App-wide settings are not in the project. They live in `app-config.db` in the system's app-data folder (`src/utils/appConfig.ts`, `src/stores/appSettings.ts`): language, audio devices, hotkeys, window chrome, the list of recent projects. Projects and themes are stored "portable first": next to the executable when that folder is writable, else in app-data (`src-tauri/src/paths.rs`).

## Audio

Playback happens in Rust only; the interface never decodes or plays anything.

- **One audio thread owns the output stream** and every playing sound (`src-tauri/src/audio/playback.rs`). Commands send it a message. It keeps one stream open across sounds and mixes into it.
- **Sounds are decoded once** and kept in memory in the output device's sample rate and channel layout (`audio/pcm.rs`), so the device callback only copies samples. A file too large for the cache plays through a pump that decodes ahead of the playhead (`audio/stream.rs`).
- **A device that goes away is noticed** (`audio/health.rs`): the sounds on it end, the interface is told (`sound_error`), and the next play opens a new stream.
- **ASIO** allows one driver per process. Listing devices reads the registry instead of loading drivers, and every call into ASIO takes one lock (`audio/devices.rs`).
- **The Record Editor** works on a recording held in memory (`audio/dsp.rs`): trim, cut, normalize, denoise, and stem separation with a BS-RoFormer model (`audio/stems.rs`, compiled in with `--features stems`).

## The local network

Two servers, both off until the user switches them on, both on a port the user picks (`src-tauri/src/lan.rs` holds what they share):

- **The Companion API** (`src-tauri/src/remote/`): a small HTTP and WebSocket API to trigger and stop sounds, for [Bitfocus Companion](https://bitfocus.io/companion) and scripts. See [companion.md](./companion.md).
- **The web UI** (`src-tauri/src/webui/`): the board in a phone's browser. Sound still comes out of the desktop. A client needs the token from the QR code; what it may read is limited to images and fonts inside the folders the desktop publishes, and what it may call to a fixed list of commands.

Neither server touches the board itself. A request becomes an event for the main window, which carries it out as if the user had clicked (`src/composables/useRemoteControl.ts`, `src/utils/boardCommands.ts`).

## Text and themes

Every string the user reads comes from `i18n/locales/*.json`, in six languages. The native menu has its labels a second time in Rust (`src-tauri/src/menu/mod.rs`), because that menu is built in Rust; a test keeps both in step. `src/utils/locales.spec.ts` checks the locale files against each other and against the code.

A theme is a set of CSS variables. Built-in themes and the per-project colours are set inline on `<html>` (`src/utils/themeTokens.ts`); a custom CSS theme or a theme file goes into one `<style>` tag (`src/utils/themeDom.ts`). Styles use the variables and never a fixed colour.

## Dialogs and what floats

Every modal is a native `<dialog>` opened with `showModal()`: `src/components/UI/ModalBase.vue`, with the behaviour in `src/composables/useModalDialog.ts`. `DialogField.vue` is the titled box most dialogs use; the settings, the project list and the language picker use `ModalBase` directly. The parent decides with `v-if` whether a dialog exists and removes it when it gets `close`; a dialog with `closable` off stays for as long as it is mounted.

A modal dialog makes everything outside it inert and is drawn above it, whatever the `z-index`. So anything that leaves its parent to float (context menu, tooltip, colour picker, drop hint) and the title bar teleport to `overlayHost()` from `src/utils/overlayHost.ts`: the dialog in front, or `<body>` when none is open. A new floating element has to do the same, or it cannot be seen or clicked while a dialog is up. The same goes for anything a script appends to `<body>`, such as a helper field to copy text from: while a dialog is open it is inert there.

When a dialog opens, the focus goes to the element marked `autofocus`, else to the first control of the content. Give `autofocus` to a safe button when the first one throws work away.

### Menus

The context menu (`src/components/UI/ContextMenu.vue`) and the menu bar in `TitleBar.vue` share their keyboard handling: `src/utils/menuNav.ts`. A menu is an element marked `data-menu-level` with `onMenuKeydown` on `keydown` and `onMenuPointerMove` on `pointermove`; its entries are `<button role="menuitem" tabindex="-1">`. The handler walks whatever can take the focus inside the level, so a slider or a colour field between the entries is reached with the arrow keys too.

- The highlighted entry is the focused one. The mouse moves the focus, and the styles use `:focus`, not `:hover`. Only the row whose submenu is open stays lit beside it.
- Tab leaves a menu: `leave` closes it and puts the focus back where the menu came from, and the browser moves on from there.
- A row that opens something does it in its `click` handler. Enter, Space and Arrow Right all arrive there; `event.detail === 0` tells a key from a pointer, and only a key moves the focus into what opened.
- While the focus is in a menu, the app's shortcuts stand down (`inMenu` in `useAppHotkeys.ts`), so that a typed letter finds an entry and does not play a sound.
- The menus are placed by script. CSS anchor positioning, `popover` with invoker commands and `focusgroup` are not available in all three web views (see "Browser support" in `AGENTS.md`).

### Lists and tips

- `UISelect.vue` is the one drop-down list. It is the system's `<select>` on Windows and macOS, and a list of the app's own on Linux and wherever it has a search field (`searchable`). Give it `group` on options for headings.
- `QuickInfo.vue` is the tooltip of an icon button, `SettingsTipLabel.vue` the label of a setting with an "i" that explains it. Both use `src/composables/useTip.ts`: hover, keyboard focus, long press (and a click for the "i"), Escape hides. The tip is teleported and placed by script. `linkTip` makes the tip the name of a button that has none, or its description.
- `ColorField.vue` is the one colour field: a swatch that opens the app's own picker (saturation and brightness field, `HueSlider`, hex input). Do not use `<input type="color">`: its system dialog does not open under gamescope and cannot be driven with a controller. It emits `update:modelValue` while the colour changes and `change` when it is set; the colour maths is in `src/utils/hsv.ts`. A panel that closes on an outside press should ignore `.color-field__panel`, which is teleported.

## Settings

The settings overlay (`src/components/Popups/SettingsOverlay.vue`) has the tabs General, Appearance, Audio, Controls, Performance & storage, Remote and About, one component each in `src/components/Popups/Settings/`. Their texts sit under `settings.<tab>.*` in the locales.

- A setting is a `SettingRow` (label, optional hint, the control in the slot) inside a `SettingsSection` (a heading and its rows). The row names the control: `UICheckbox` and `UISelect` pick up the row's label and hint by themselves; a plain `<input>` binds the slot's `labelId` and `describedBy`.
- Bind the control straight to its store with `bindSetting(get, set)`, or `projectSetting(key, read)` for a value in the project file (`src/composables/useSettingBinding.ts`). There is no local copy, so a change made elsewhere shows at once.
- Mark a setting stored in the project file with `project` on its row: it shows the "Project" badge.
- Sub-tabs are listed in `src/utils/settingsTabs.ts`; their ids are unique across tabs. A tab wraps its sections in `<SettingsSubtabs tab="…">` and each section names its sub-tab with `sub`; a heading that only repeats the sub-tab's name gets `heading="search"`, so it shows only in the search results. `appStore.openSettingsTab(id)` takes a tab or a sub-tab id.
- The search field shows the General, Appearance, Controls, Performance and Remote tabs at once, every sub-tab included, and hides every row that does not match its label, hint or `keywords`; a section or tab without a match hides as a whole (`src/composables/useSettingsScope.ts`). A new tab built from rows is added to that list in the overlay; a part that is not (Audio, the two hotkey lists, About) gets an entry in `ELSEWHERE` and is offered as a jump.

## Keyboard and controller

The arrow keys and a game controller move the focus through the window; both feed the same intents in `src/composables/useFocusNav.ts`, so a controller does what the keyboard does. Where the focus goes is plain geometry in `src/utils/focusNav.ts` (nearest row, then nearest column, with the column kept through rows of different widths), tested in Node.

- The window is cut into regions marked `data-nav-region`: `menubar`, `navbar`, `tabs`, `board`, `player`. An arrow key looks inside the focused control's region first, then in the whole window or the dialog in front. F6 and Shift+F6 jump between regions. A region marked `data-nav-wrap` (the board) continues on the next row past the end of one.
- The board and the tab strip are one Tab stop each: `useRovingFocus(root, selector)` keeps exactly one item at `tabindex="0"`, the others at `-1` with `data-nav-item`. A new list of items that should be a single Tab stop uses it the same way.
- A control that needs the arrow keys itself (text fields, `<select>`, sliders, radio groups, listboxes, menus) keeps them. An element that takes over the keys for a while marks itself `data-owns-keys`, as a sound does while it is being moved.
- Each tab remembers its focused sound and gets it back when the tab comes back.
- Controller: read only while one is connected and the window has the focus, since the app often runs next to a game. Standard mapping: D-pad and left stick move, A activates, B goes back (sends Escape, else closes the dialog in front), X opens the context menu, Y stops all sounds, LB and RB switch tabs, LT and RT page, the right stick scrolls, View toggles multi-select, Menu opens and closes the settings. Held directions repeat. Steam Input can send the D-pad as arrow keys as well; `createTwinFilter` drops the second copy.
- Focus moved by a controller is moved by script, which the browser does not count as keyboard use: `useFocusNav` sets `html[data-input="pad"]` so that `base/_focus.scss` shows the ring; a pointer press clears it.
- Sounds can be moved without a pointer: "Move" in the context menu, then the arrow keys or D-pad; Enter or A puts the sound down, Escape or B puts it back (`movingSoundPath` in the app store, `onMoveKey` in `SoundContainer.vue`).
- While a hotkey is being recorded (`setHotkeyCapture` in `src/utils/hotkeys.ts`), the app's shortcuts stand down.

Touch: a long press (`useLongPress` in `src/utils/longPress.ts`) opens the context menu for touch and pen on every platform. Hover styles sit inside `@media (hover: hover)`, so a tapped button does not stay lit; targets grow to 44 px under `pointer: coarse`.

## Tests

- **Frontend:** [Vitest](https://vitest.dev/), specs next to the code (`src/**/*.spec.ts`). They run in Node without a browser, which is why logic lives in `src/utils/` and components stay thin.
- **Backend:** `cargo test` in `src-tauri/`. Project-file tests work on real SQLite files in a temporary folder. Tests that need a sound card are skipped unless `RUN_SLOW_TESTS` is set.
- **CI** (`.github/workflows/ci.yml`) runs lint, type check and both test suites on pull requests and on pushes to the main branches; `.github/workflows/audit.yml` checks dependencies for known vulnerabilities.

There is no automated test that drives the windows. What a change does on screen has to be tried by hand, on each system it may behave differently on.
