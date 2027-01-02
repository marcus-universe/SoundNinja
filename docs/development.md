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
| `npm run tauri:serve:full` | With stem separation and voice search, like the releases. Needs a C++ compiler and [CMake](https://cmake.org/), and fetches [ONNX Runtime](#onnx-runtime) the first time. |
| `npm run dev` | The dev server that `tauri:serve` starts by itself. A browser shows only a notice there, see [below](#opened-in-a-browser). |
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
  foldersync.rs           the sounds folder of a folder project: scan, file operations, watcher
  duplicates.rs           which sound files have the same content
  speech/, modelfile.rs   voice search, and the download of the models it and the stems need
  model_setup.rs          downloads models for the Windows installer, without a window
  onnx.rs                 loads ONNX Runtime, which stem separation and Moonshine run on
  midi.rs                 the MIDI device and its messages
  soundboard.rs, fsx.rs, paths.rs   export/import as ZIP, file access, where data lives
  remote/, webui/, lan.rs the two servers on the local network
  menu/, toolwin.rs, hotkeys.rs     native menu, secondary windows, global hotkeys
```

The interface calls the backend with `invoke('command_name', …)` and hears from it through events (`listen`). A command exists for the interface only when it is in the `invoke_handler` list in `src-tauri/src/lib.rs`.

### Three kinds of window, one bundle

Every window loads the same bundle, and `src/components/AppShell.vue` decides what it is:

- **The main window** owns the project, the menu, the hotkeys and the servers.
- **Tool windows** (Record Editor, Theme Creator, Now Playing) have no project open. They ask the main window for what they need and hand results back, all through events. The theme comes the same way (`page_theme`, `src/composables/useAppTheme.ts`), and clips from the Record Editor go to the board with `record_import` (`src/utils/recordImport.ts`). A sound of the board goes the other way with `record_edit`; a Record Editor that has just opened asks for it with `record_request_edit`. The edited version comes back with `record_replace`, and the main window answers with `record_replaced` (`src/utils/soundEdit.ts`, `useBoardSound` in the editor, `useRecordEditorBridge` in the main window). They are created in Rust (`src-tauri/src/toolwin.rs`), because on Windows a window built from JavaScript gets a web view that never comes alive.
- **The web UI** is the same bundle served to a browser on the local network. There is no backend behind `invoke` there; `src/utils/runtime.ts` (`isRemote`) tells the two apart, and `src/utils/webuiHost.ts` carries state and commands over a WebSocket.

On Windows and Linux the title bar with its menu is drawn in HTML by default (`src/components/Assets/TitleBar.vue`); macOS keeps the native one. Both menus emit the same `menu_*` events, so there is one place that handles them (`src/app.vue`).

### Opened in a browser

The address of the dev server (`http://127.0.0.1:3000`) in an ordinary browser shows a notice and nothing else. The interface calls the Rust side for everything, and outside the app's window there is nothing to call: `hasHost` in `src/utils/runtime.ts` is false there, and `src/app.vue` does not start the interface. Nuxt prints the errors of every page that has the dev server open in the terminal of `tauri:serve`, so a tab left open would otherwise fill it with errors that are not the app's.

## Project files

A project is one SQLite file, `project.sninja`, in a folder of its own, with its backups (`.bak`), its sounds and its images next to it (see [Folder projects](#folder-projects)). Files from before 0.9 may stand alone, reference sounds anywhere and hold audio inside; they are still read, never written.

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

### Folder projects

Every project is a folder. The board and the folder show the same thing:

```
<project>/
  project.sninja          settings, tabs, groups, everything about a button
  sounds/<Tab>/<Group>/   one folder per tab, one subfolder per group, the audio files inside
  gifs/                   the GIF library of this project
  .trash/                 what was deleted in the app, kept so that undo can bring it back
```

A file without the `folderSync` flag in its meta is from an older version. `openProjectFlow` asks where its folder goes (`ProjectFolderDialog.vue`; the answer is remembered in the app setting `convertedProjects`) and calls `openProject` with `saveTo`:

1. The old file is only read. Moved sounds are located, embedded audio is unpacked; if that fails, so does the open, because it may be the only copy.
2. `fillProjectFolder` (`src/utils/projectFolder.ts`) fills the new folder. The sync starts with an empty baseline, so every sound counts as new and is copied (or linked) into the folder of its tab. Images from the app's library are copied to `gifs` (`folder_adopt_gifs`).
3. The project file is copied last, so a folder that is half there is no project yet. Then the board on screen is replaced and saved.

When a step fails or the user cancels, the folder is removed and the project that was open is still open. A folder that holds anything is never used: `claimProjectFolder`. Save As, saving as a copy and the ZIP import (unpacked beside the projects first) end in a folder the same way. `folder_estimate` gives the dialog size, free space and whether the place can be written to.

- **Three states.** The board, a scan of the folder, and a baseline: what both agreed on after the last sync, kept in memory (`src/utils/folderSync.ts`). Board against baseline gives file operations; scan against baseline gives changes to the board. One state alone could not tell "deleted in the app" from "added in the folder".
- **The board goes first.** A sync writes the board's changes to disk, then scans, then takes over what is new on disk. The other order would read an edit that has not reached the disk yet as a deletion made in the folder.
- **What the folder changes is not an undo step.** It is applied to the board and to every kept copy of it (undo, redo, the snapshot from opening), so that an undo cannot bring back a button whose file is gone.
- **A sound in several tabs has one file.** It lives in the folder of the tab that held it first; the other tabs get a link. A link is a small JSON file ending in `.snlink`, not a symbolic link: those need rights on Windows and do not survive exFAT sticks or cloud folders. Symbolic links and junctions made by hand are followed all the same.
- **Linked folders.** A `.snlink` in `sounds/` that points to a folder is a tab whose files stay where they are, for instance on another disk. Removing such a tab removes the link only. When the target cannot be reached, the tab keeps its buttons.
- **Nothing is overwritten and nothing is deleted.** A name that is taken gets a number (`name (2).wav`). What the app removes or replaces goes to `.trash`, into a folder per sound that keeps every version. An undo asks for the version by its file name, so a new version never gets a name that a kept copy of the board uses. The backend moves files only out of the sounds folder and the folders linked into it (`src-tauri/src/foldersync.rs`).
- **The logic is pure.** `src/utils/folderLayout.ts` computes plans from plain data and has no file access; `folderSync.spec.ts` runs it against a disk held in memory.
- **When a sync runs.** After edits on the board, before every save, when the window gets the focus, and when the watcher reports a change in the folder (`src/composables/useFolderSync.ts`).

### Groups on the board

A group (`Separator`) has a `width` in twelfths, or none, and `collapsed`. `packGroups` in `src/utils/groupPacking.ts` is a pure function: order, widths and heights in, column and position out. Each group goes to the highest free place; one without a width takes that of the gap it lands in. `useGroupLayout.ts` measures the cards and applies the result as grid columns and offsets. The cards stay direct children of the board in their order, because dragging reads the layout from the DOM; a folded group and one a search hides stay in the DOM for the same reason. Folding is saved and is not an undo step.

With the setting `freePlacement` the buttons of a group have places of their own. A place belongs to a sound on a tab (`tabSpots`, in rem, so that it survives a change of the font size), the height to the group (`height`). `src/utils/freePlacement.ts` is the arithmetic without a component: where a button without a place goes, the nearest free place for a dropped one, snapping, and the height of a row: buttons with the same top edge are as high as the highest of them, where there is room (`rowHeights`). `useFreeLayout.ts` measures, draws and drags; SortableJS is off for sounds then, because it only knows an order. Buttons stay in the DOM in their order, so the arrow keys and the order without the setting are not affected. While a search or a sort order is active, and in the web UI, buttons line up and the places are kept.

### Images of the buttons

The web view loads them as files through the asset protocol, whose scope in `tauri.conf.json` holds the image cache only. The other two places an image can be in, the `gifs` folder of a folder project and the image library in the app data, are opened to it by `gifcache.rs` when a project asks for its images.

### Duplicates

`find_duplicate_files` compares files of equal size by their SHA-256. `mergeDuplicates` in `src/utils/duplicates.ts` turns a group into one sound: tabs, places, tags, hotkeys and MIDI keys of the others go to the one that stays. It never touches a file; in a folder project the ordinary sync then moves the copies to `.trash` and writes the links, and one undo brings everything back.

## Search and filters

`src/utils/boardFilter.ts` holds all of it, without a component: which sounds pass (`filterBoard`), the file types there are, the suggestions, and the repair of a misheard name (`spokenName`). The text belongs to the window (`appStore.Searchbar`), the chosen tags and file types to the project (`selectedTagIds`, `selectedFileTypes`). `SearchBar.vue` is a combobox for free text: nothing is highlighted until an arrow key does it, so Enter never picks something by surprise. `FilterPanel.vue` stands beside the board, or in a dialog when the window is narrower than 900 px (`narrowWindow.ts`).

### Voice search

Compiled in with `--features speech`, CPU only. Without the feature the commands exist and `get_speech_status` answers `available: false`, which hides the microphone.

Two engines stand behind one trait (`src-tauri/src/speech/engine.rs`): Whisper `base` through `whisper-rs` (`whisper.rs`), which knows every language of the app, and [Moonshine](https://github.com/moonshine-ai/moonshine) through ONNX Runtime (`moonshine.rs`), which is several times faster but has one model per language and none for French. `models.rs` lists what there is and what is suggested.

- No model is shipped. `modelfile.rs` downloads pinned revisions, checks size and SHA-256, and checks again whenever a model is loaded. Only models under the MIT license are listed.
- `speech_listen` records through the ordinary recorder and loads the model meanwhile, on a thread of its own. After 0.3 s of quiet the model begins with what was said until then; speaking again throws that away. 0.9 s of quiet are the end (`Pause`), 0.5 s when the text is the name of a sound. Without a word it gives up after 4 s. Nothing stays in memory between two searches.
- Nobody waits for a model: `speech_stop` with `cancel` returns at once, and the model is told to stop through a flag that both engines look at while they work.
- Only the part with speech goes to the model. Whisper also gets a shorter window than its usual 30 s (`context_for`); below 768 steps it begins to mishear.
- The capture stream asks PulseAudio for 50 ms at a time (`capture_buffer` in `audio/record.rs`). Left to itself the server hands over two seconds at once, and every pause is noticed that much later.
- The names of the sounds and tags go to the model as hints. Without them "air horn" comes back as "airborne". Whisper takes them as a prompt; with Moonshine, the pieces a name is made of get a bonus while the text is put together.
- `.cargo/config.toml` fixes the CPU features whisper.cpp is built for; left alone it uses whatever the build machine has, and the app would crash elsewhere. `cpu_can` in `speech/whisper.rs` asks for the same set. Change both together.
- The tests that run the real models are ignored by default; their comments say how to start them.

The suggestion for a language comes from a measurement in December 2026: 40 single words per language, recorded by volunteers (the [Multilingual Spoken Words Corpus](https://mlcommons.org/datasets/multilingual-spoken-words/)), with the names of 40 sounds as hints, on a desktop processor. Japanese is not in that corpus; there it was whole sentences from [FLEURS](https://huggingface.co/datasets/google/fleurs), counted by wrong characters.

| | Whisper Base | Moonshine Small | Moonshine Tiny |
|---|---|---|---|
| Time per search, 4 threads | 1.07 s | 0.16 s | 0.07 s |
| Time per search, 2 threads | 1.83 s | 0.14 s | 0.06 s |
| Sounds found, German | 24 of 40 | 24 | 17 |
| Sounds found, English | 25 | 27 | 23 |
| Sounds found, Spanish | 26 | 25 | 31 |
| Sounds found, Chinese | 23 | no model | 22 |
| Wrong characters, Japanese | 18.8 % | 18.1 % | 5.1 % |

These times are from before the work on speed in January 2027. Before and after it, with 30 words per language on four cores of a server:

| Time per search, median | before | after |
|---|---|---|
| Whisper Base | 1.7 s | 0.9 s |
| Moonshine Small | 0.145 s | 0.045 s |
| Moonshine Tiny | 0.07 s | 0.015 s |

The price, in words found: Whisper in German 12 → 10, in English 18 → 19; Moonshine Small in German 14 → 15, in English 23 → 19; Tiny 10 → 13 and 17 → 20.

The recordings are cut tight and of mixed quality, so the numbers are good for comparing the models and not for how often a search works.

### ONNX Runtime

Stem separation and Moonshine use the `ort` crate, which loads ONNX Runtime as a library while the app runs. `node scripts/onnxruntime.mjs [rust target]` fetches Microsoft's builds, checks them against checksums and puts them into `src-tauri/onnxruntime/`: the library and the WebGPU add-on, which computes on the graphics card. Macs with an Intel processor get an older version and no add-on, because Microsoft builds neither for them any more. On Macs with Apple Silicon the library needs macOS 14; `--config src-tauri/tauri.onnxruntime.json` packs that folder into the app. The `:stems` and `:full` scripts do both, and so do the release builds.

Left to itself `ort` ends the whole process when it finds no library. Everything that uses it calls `onnx::ready` first, which reports an error instead. It also registers the add-on; without one, or without a graphics card, everything computes on the processor. A session always names its device, because the runtime may pick an untried one by itself. `ORT_DYLIB_PATH` names another library, for builds that bring none along.

## Audio

Playback happens in Rust only; the interface never decodes or plays anything.

- **One audio thread owns the output stream** and every playing sound (`src-tauri/src/audio/playback.rs`). Commands send it a message. It keeps one stream open across sounds and mixes into it.
- **Sounds are decoded once** and kept in memory in the output device's sample rate and channel layout (`audio/pcm.rs`), so the device callback only copies samples. A file too large for the cache plays through a pump that decodes ahead of the playhead (`audio/stream.rs`).
- **A device that goes away is noticed** (`audio/health.rs`): the sounds on it end, the interface is told (`sound_error`), and the next play opens a new stream.
- **ASIO** allows one driver per process. Listing devices reads the registry instead of loading drivers, and every call into ASIO takes one lock (`audio/devices.rs`).
- **The Record Editor** works on a recording held in memory (`audio/dsp.rs`): trim, cut, normalize, denoise, undo in steps, and stem separation with a BS-RoFormer or a Demucs model (`audio/stems/`, compiled in with `--features stems`). Before it loads a sound of the board it reads the length from the header and refuses one that does not fit into the free memory (`memory.rs`). The interface gets peaks for the part it shows and never the audio. `src/components/Popups/RecordEditor.vue` puts the parts in `src/components/Recorder/` together; what they work on is in `useTakeRecorder`, `useEditSession`, `useSessionPlayer`, `useClipList`, `useStemsWork` and `useBoardSound`.
- **Stem separation** goes block by block. `engine.rs` decides between processor and graphics card, a card has to compute one block like the processor first. BS-RoFormer takes more memory for a longer block; `longest_block` picks one for the memory that is free, and `graph.rs` rewrites the model for it while it is loaded. After each block a `stems_progress` event says how long blocks take; `notes.json` beside the model keeps that, and what is known about the card, for the next separation. `cancel_split` ends the work in the middle of one. Details in [stems-model.md](./stems-model.md).

## The local network

Two servers, both off until the user switches them on, both on a port the user picks (`src-tauri/src/lan.rs` holds what they share):

- **The Companion API** (`src-tauri/src/remote/`): a small HTTP and WebSocket API to trigger and stop sounds, for [Bitfocus Companion](https://bitfocus.io/companion) and scripts. See [companion.md](./companion.md).
- **The web UI** (`src-tauri/src/webui/`): the board in a phone's browser. Sound still comes out of the desktop. A client needs the token from the QR code; what it may read is limited to images and fonts inside the folders the desktop publishes, and what it may call to a fixed list of commands.

Neither server touches the board itself. A request becomes an event for the main window, which carries it out as if the user had clicked (`src/composables/useRemoteControl.ts`, `src/utils/boardCommands.ts`).

## Text and themes

Every string the user reads comes from `i18n/locales/*.json`, in six languages. The native menu has its labels a second time in Rust (`src-tauri/src/menu/mod.rs`), because that menu is built in Rust; a test keeps both in step. `src/utils/locales.spec.ts` checks the locale files against each other and against the code.

A theme is a set of CSS variables. Built-in themes and the per-project colours are set inline on `<html>` (`src/utils/themeTokens.ts`); a custom CSS theme or a theme file goes into one `<style>` tag (`src/utils/themeDom.ts`). Styles use the variables and never a fixed colour.

The built-in themes are in `src/utils/themePresets.ts`, each with its family and its font. `themePresets.spec.ts` checks that text stays readable on every surface (4.5:1, borders and accents 3:1); what falls short in older themes is listed there by name. The fonts (`src/utils/themeFonts.ts`, `src/assets/scss/base/_fonts.scss`) come from [Fontsource](https://fontsource.org/) and are part of the app. Styles name them through `$fontRegular`, `$fontSemiBold`, `$fontBold` and `$fontBlack`, which are CSS variables a theme sets. There is one font family per weight, so `font-weight` does nothing. After adding a font, run `node scripts/font-licenses.mjs`; it writes the licenses the app ships in `public/font-licenses.txt`.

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

- `UISelect.vue` is the one drop-down list. It is the system's `<select>` on Windows and macOS, and a list of the app's own on Linux and wherever it has a search field (`searchable`). Give it `group` on options for headings. The Record Editor uses the Select, Menu and Progress of [ui-sdk](https://github.com/vercel-labs/ui), drawn with the tokens in `src/assets/scss/base/_ui-sdk.scss`. The library stays in the chunks of the tool windows (`manualChunks` in `nuxt.config.ts`); using it in the main window adds to what loads at the start.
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
- Shift or Ctrl (Cmd) with a click or Enter on a sound selects instead of playing, and switches multi-select on (`startSoundSelection` in the app store; it ends with the last selected sound). The context menu of a selected sound is for the whole selection: `contextMenu.targetPaths` names the sounds, and the store actions it calls take a list of paths, one undo step per call.
- While a hotkey is being recorded (`setHotkeyCapture` in `src/utils/hotkeys.ts`), the app's shortcuts stand down.

Touch: a long press (`useLongPress` in `src/utils/longPress.ts`) opens the context menu for touch and pen on every platform. Hover styles sit inside `@media (hover: hover)`, so a tapped button does not stay lit; targets grow to 44 px under `pointer: coarse`.

## MIDI

`src-tauri/src/midi.rs` knows one device by name, looks for it every two seconds, and sends each message as `midi_message`. `src/composables/useMidi.ts` decides in the main window what it does. Device and app actions are app settings (`midiInput`, `midiBindings`); the keys of sounds are the project setting `soundMidi`. While the settings page is listening, `midiInput.capture` takes the messages and nothing is triggered. Knobs and buttons that send control changes count as pressed when they pass the middle upwards (`createPressDetector`).

A new action goes into `MIDI_ACTIONS` in `src/utils/midi.ts`; the compiler then asks for it in `useMidi`, and the locale test for its name.

## Windows installer

`src-tauri/installer/installer.nsi` is Tauri's [NSIS](https://nsis.sourceforge.io/) template with pages of its own; compare it with the template of the new version when the Tauri CLI is updated. Next to it:

- `ui.nsh`: the window, its colours and the helpers that place and colour controls. Sizes are written for 96 dpi and scaled to the screen.
- `models.nsh`: the page with the AI models, and the one that downloads them.
- `strings.nsh`: every text in the six languages. Windows decides which one is shown; the language picked on the welcome page is that of the app.
- `rail-*.bmp`: the logo and the wave at the side, drawn by `scripts/installer-art.sh`.

The installer has no download code. It starts the app it has just installed as `soundninja --install-models <models folder> <language> <status file> <ids>` (`src-tauri/src/model_setup.rs`), which opens no window, writes the progress of each model into the status file and stops when a file named `<status file>.cancel` appears. The sizes, languages and links on the page stand in `models.nsh`; `cargo test --features stems,speech` fails when they differ from the models the app has.

## Tests

- **Frontend:** [Vitest](https://vitest.dev/), specs next to the code (`src/**/*.spec.ts`). They run in Node without a browser, which is why logic lives in `src/utils/` and components stay thin.
- **Backend:** `cargo test` in `src-tauri/`. Project-file tests work on real SQLite files in a temporary folder. Tests that need a sound card are skipped unless `RUN_SLOW_TESTS` is set.
- **CI** (`.github/workflows/ci.yml`) runs lint, type check and both test suites on pull requests and on pushes to the main branches; `.github/workflows/audit.yml` checks dependencies for known vulnerabilities.

There is no automated test that drives the windows. What a change does on screen has to be tried by hand, on each system it may behave differently on.

## Screenshots

The pictures of the website and the README come from the real app. `scripts/demo-project.mjs` builds a board to show (it needs ffmpeg and a connection, the images come from GifSnap), `scripts/demo-theme.mjs` puts that board in one of the built-in themes, `scripts/screenshots.sh` runs the debug build on a virtual screen with settings of its own, clicks, takes the pictures and films the loops in which the GIFs move. Linux only; how to use them is written at the top of each file.
