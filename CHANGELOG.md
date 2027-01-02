# Changelog

What changed for people who use Sound Ninja, newest first. Versions follow [semantic versioning](https://semver.org/); the format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

Releases up to 0.8.1 are described on the [releases page](https://github.com/marcus-universe/SoundNinja/releases).

## Unreleased

## 0.9.1 - 2027-01-02

### Added

- "Edit in Record Editor" in the right-click menu of a sound opens it in the Record Editor, whatever its format. "Replace sound" puts the edited version on the same button, which keeps its name, colors, tabs, tags, volume, hotkey and MIDI key; one undo on the board brings the old sound back. To keep both, add the edited version to the list and import it as a new sound. The result is a WAV file. When the editor still holds an unsaved recording, it asks first whether to keep it in the list or to discard it.

### Fixed

- Project folders: an undo after "Replace audio" left the newer file in the folder, where it came back as an extra button. And when a sound was replaced twice, its first file was gone for good. Every version is now kept in the `.trash` folder of the project, and undo and redo go through all of them.
- The length and the file size of a sound are read again after its audio was replaced.
- "Place buttons freely": buttons kept only the height of their own name, so rows with a name in two lines became uneven as soon as the setting was on. Buttons beside each other have the same height again, also after one was dragged.

## 0.9.0 - 2026-12-29

### Added

- Every project is a folder now. "New Project" asks for a folder and puts the project file, a `sounds` folder and a `gifs` folder into it. Every folder in `sounds` is a tab, every folder inside a tab folder is a group, and audio files put there show up as buttons. It works both ways: creating, renaming and removing tabs and groups, and adding and moving sounds in the app, does the same to the folders and files. What is deleted in the app goes to a `.trash` folder in the project.
- A project from an older version gets a folder of its own when it is opened. The app asks once where it goes and whether the sounds are copied into it or linked there, and says how much room they take. The old project file and the original sounds stay as they are, and copying can be cancelled. Picking the old file again offers the folder made before.
- Groups can stand side by side. Pull the right edge of a group, or pick a width in its right-click menu; the other groups fill the space that is left without gaps. A double click on the edge sets the width back to automatic.
- Several sounds can be selected without switching to multi-select first: Ctrl (Cmd on macOS) and a click takes sounds one by one, Shift and a click everything from the last one to this one. Multi-select ends by itself when nothing is selected any more, for instance after a click on empty space.
- A right-click on a selection opens the menu for all of it: volume, loop, tabs, tags, group, colors, background image, remove and rename. Rename gives each sound a field of its own, or all of them one name with a number. Each change is one undo step.
- Buttons can be placed freely: Settings › Controls › Behavior › "Place buttons freely". They stay where they are dropped instead of lining up, snap to their neighbours on the way (Alt switches that off), and every group keeps its arrangement. Pulling the bottom edge of a group sets its height, a double click sets it back to automatic. "Line up buttons again" in the right-click menu of the board puts them back into rows. The setting is off at the start.
- "Fit button width to the name" in Settings › Appearance › Buttons: buttons with a short name get narrower instead of leaving empty space beside it.
- Groups can be folded with a click on their name, one by one or all at once from the right-click menu. A folded group shows how many sounds it holds and whether one of them is playing, opens when a sound is dragged over it, and shows what a search finds in it. The project remembers what is folded.
- Search and filters are one thing now. The search field opens with the filters beside the board: tags, file types (MP3, WAV, OGG, …) with the number of sounds that have each, and the order of the board. In a narrow window the filters slide over the board. What is switched on shows as chips below the search field; a press takes a chip off. The filter button in the navbar is gone.
- Suggestions while typing in the search field, taken from the project: words that several sounds share, sounds, tags and file types.
- Search by voice. The microphone in the search field listens until you pause and searches for what you said. Recognition runs on this computer with a model that is not part of the app: Settings › Performance & storage › Voice search downloads one and removes it again. There are three to choose from. Moonshine Small and Moonshine Tiny answer in a fraction of a second, also on weak hardware, and know German, English, Spanish, Japanese and Chinese (Tiny only for Chinese). Whisper takes about a second and knows French as well. The app suggests one for its language. The model begins to work in the first short pause, so the text is often there when you are done. Listening ends after four seconds without a word, and Escape, typing or a press on the microphone while it recognises gives up at once. Not in the Linux ARMv7 build.
- 14 new themes: Catppuccin (Latte, Frappé, Macchiato, Mocha), Rosé Pine (also Moon and Dawn), Tokyo Night (also Storm and Light), Nightcall, Synthwave, Redline and Matrix.
- Every theme has a font of its own, for the main window and the web UI. The fonts are part of the app. The Theme Creator can set the font of the interface too, offers the built-in fonts, and a theme loaded there brings its font along.
- Themes are picked from cards that show a small board in the colours and the font of each theme, sorted by family, with a filter for dark and light ones. Theme files of your own have a card as well.
- The Windows installer can download the AI models along with the app: BS-RoFormer or Demucs for stem separation, and Moonshine or Whisper for voice search. A page shows each with its size, its license and a link to where it comes from on Hugging Face. Nothing is ticked at the start, the download can be skipped, and the settings offer the same models later.
- The install scripts for Linux ask at the end whether to download the AI models, with the size of each and a link to its page on Hugging Face. Enter downloads none.
- The Record Editor puts clips into any tab and into any group of it, and makes a new tab or a new group for them on the way.
- "Save as file…" in the Record Editor writes the recording, the selection or a clip of the list to a WAV file, without adding it to the board.
- Full screen for the waveform in the Record Editor (F): it leaves only the waveform and its tools. Below the waveform the whole recording is shown in small; the marked part of it can be dragged.
- A second model for stem separation: Demucs v4. It takes seconds where BS-RoFormer takes most of a minute, but separates a little less cleanly. Its weights are for non-commercial use only. The Stems menu of the Record Editor and the settings switch between the two.
- Stem separation can compute on the graphics card, through Direct3D 12, Vulkan or Metal. The first separation with a model tries the card, and it is used only when it computes the same as the processor and is faster. Settings › Performance & storage › Stem separation chooses between automatic, graphics card and processor, shows what came out, and sets the number of processor threads. Not on Macs with an Intel processor.
- The Record Editor shows how far a stem separation is and about how long the rest takes, and can stop it.
- MIDI controllers. Settings › Controls › MIDI picks the device and binds keys, pads, knobs and faders to play / pause, stop all, repeat, volume and the tabs. "Set MIDI…" in a sound's right-click menu waits for the key or pad that is to play it. The bindings of sounds belong to the project. A controller that is plugged in later is picked up by itself.
- "Find Duplicate Sounds…" in the File menu finds files with the same content and merges their buttons into one, which appears in all tabs and groups the others were in. In a folder project the extra copies go to its `.trash` folder and links take their place.
- A folder from elsewhere, for instance on another disk, can be linked into a folder project instead of copied. Importing into a folder project asks which of the two is wanted.
- The navbar shows what is happening to the open project: unsaved changes, a save in progress with its step and percentage, "Saved", and a failed save with a way to try again. The window title carries a dot while there are unsaved changes.
- Opening a project, Save As, and soundboard export and import show a dialog with the current step and a progress bar.
- When a project file was changed by another program or a second Sound Ninja since it was opened, saving asks what to do: overwrite, save as a copy, or reload.
- When the audio output device is unplugged or switched off, the app says so, and the next sound that is played opens the device again.
- A warning when a backup could not be written, or when an audio file is too large to be stored inside the project.
- Recording from devices that deliver 8-bit, 24-bit or 64-bit samples.
- A recording device that goes away ends the take and keeps what was recorded.
- The whole window can be used with the arrow keys and with a game controller (also a Steam Deck or Steam Frame). The arrow keys move between sounds, tabs, the navbar, the player and the menu bar; F6 jumps from one area to the next. On a controller: D-pad or left stick to move, A to play or press, B to go back, X for the context menu, Y to stop all sounds, LB and RB to switch tabs, LT, RT and the right stick to scroll, View for multi-select, Menu for the settings. The controller is only read while the window has the focus, so it does nothing here while a game is in front.
- Sounds can be moved without a mouse: "Move" in the context menu, then the arrow keys or the D-pad, Enter or A to put the sound down, Escape or B to put it back.
- Companion and other clients of the remote API get the colours of sounds, and the tabs with their colours, groups and order. Renaming, recolouring or moving something reaches them right away. With version 1.1.0 of the Companion module, buttons keep their names and colours up to date by themselves.
- "Move to group" in a sound's context menu puts the sound into an existing group of the tab, into a new group of its own, or out of every group. With several sounds selected, the bar at the top does the same for all of them.

### Changed

- "Save As" makes a project folder under the name you type, with every sound and image in it. Saving as a copy, importing a soundboard ZIP and opening a project from a newer version do the same. A single project file without its sounds is not made any more, so the question what goes into the file is gone too.
- "Open Project Folder" in the Edit menu opens the folder of the project that is open. It used to open the folder all projects are in.
- Groups look lighter: a thin border, a hint of their colour, a header with the number of sounds, and more room to the scrollbar.
- Opening a project no longer writes to it.
- A backup takes the place of a project file only when the file is damaged, and only after asking. A file that is in use by another program is reported and left as it is.
- Quit from the menu and installing an update now go through the same path as closing the window: unsaved changes are saved or asked about first, and a save that is running finishes.
- The web UI and the Companion server check their access tokens in constant time, and the web UI's token comes from the operating system's random source. The web UI can read files only inside the folders the desktop shares with it. A server that is switched off ends the connections it had.
- Wording was revised in all six languages so that one thing has one name, and every message the app can show is translated, including the Record Editor and file dialogs.
- The Record Editor was rebuilt. It follows the theme of the board, as does the Now Playing window. Every control has its name above it, undo takes back more than one step, the waveform stays sharp at any zoom, and the wheel zooms smoothly. Playing from inside a selection ends where the selection does. Keys: Space plays, I and O set the ends of the selection, the arrow keys move the playhead, + and - zoom, Escape leaves full screen or clears the selection.
- The Theme Creator opens from a button beside the All / Dark / Light filter of the theme cards.
- The built-in themes are listed as "Sound Ninja" and "Sound Ninja Light".
- The name of the open tab is dark where white could not be read on the colour of the tab.
- Solarized, Monokai, Dracula, Nord, Gruvbox and Cobalt keep their colours but have a font of their own now, so projects with one of them look a little different.
- Dialogs, the settings and the project list are real modal windows now: the keyboard focus starts inside and stays inside, Escape closes the one in front, and focus goes back to where it was. A question never opens with the focus on the answer that throws work away, and Enter and Space press a button the keyboard went to even when the key is also a shortcut. The window can still be moved, minimised and closed from the title bar while one is open.
- The right-click menus and the menu bar work from the keyboard: the arrow keys move through the entries, Home and End jump to the ends, a letter jumps to the next entry that starts with it, Right opens a submenu and Left closes it, Escape goes back one step, Tab closes the menu and moves on. F10 moves to the menu bar and back. A menu of the menu bar stays open until something is chosen or the user clicks elsewhere; it no longer closes because the mouse left it. Ticks in the menus look the same everywhere, and the menus follow the theme's background colour.
- One kind of drop-down list everywhere. The capture device list and the font lists of the Theme Creator are now the same list as the others; the font lists can be searched and used from the keyboard. On Linux every list is drawn by the app, because the system's list does not show up under gamescope (Steam Deck, Steam Frame).
- Tooltips also show when a button is reached with the keyboard and after a long press on a touch screen; Escape hides them. The "i" next to a setting is a button now: hover, focus, click or tap shows the hint, which no longer gets cut off at the edge of the settings.
- The app has its own colour picker for tags, groups, tab and button colours and the Theme Creator, in place of the system's colour dialog, which did not show up under gamescope (Steam Deck, Steam Frame). Pick the colour on a field with the mouse, a finger or the arrow keys (Shift for bigger steps), set the hue on the slider, or type a hex code.
- Every control shows the same focus ring when it is reached with the keyboard, also the ones that showed none before (sliders, checkboxes, icon buttons). A theme can change it with `--focus-ring-color`, `--focus-ring-width` and `--focus-ring-offset`.
- The settings are sorted anew into General, Appearance, Audio, Controls, Performance & storage, Remote and About, and the larger tabs have sub-tabs (for example Appearance: Theme, Window, Buttons, Player, Interface; Controls: Behavior, App actions, Sound triggers). The player settings moved to Appearance, "GIFs play only on hover" to Appearance › Buttons, and "Stop on retrigger", "Overlap sounds" and drag reordering to Controls › Behavior. A search field finds a setting by its name or description across all tabs and sub-tabs; the search shortcut (Ctrl+F unless changed) goes there while the settings are open. Settings that are stored in the project file, and so differ from project to project, carry a "Project" badge. The Companion server and the web control are set up the same way, side by side under Remote.
- The board and the tab strip are one Tab stop each; the arrow keys move inside them. Each tab remembers which sound had the focus.
- A long press opens the context menu on a touch screen or with a pen on every platform, not only in the web UI. Buttons no longer stay lit after a tap, and the navbar, tab and player buttons are larger on a touch screen.
- A two-finger swipe on a trackpad scrolls the tab strip smoothly; a mouse wheel still steps through it.
- Sound buttons show the focus ring in the text colour, so that it stands out from their border.
- In multi-select, the ring around a selected sound has the colour of that sound's border instead of the theme colour.
- Sounds start faster, durations are exact, and waveforms cost less to draw. Scrolling the board with a mouse wheel or controller stick is smoother.
- The Windows installer and uninstaller have a new look: dark throughout, larger, with the steps at the side, and sharp on high-resolution screens. They speak all six languages of the app. The page before this offered the stem model with its box ticked; now nothing is downloaded unless it is ticked, and silent installs download nothing.
- All dependencies were updated.

### Fixed

- Recording over PulseAudio got its sound in pieces of two seconds: the level meter jumped, and up to two seconds were missing at the end of a take.
- With "Uniform button height" all buttons were taller than the tallest one needs.
- The names in the list of missing sounds were black on the dark theme.
- Text in the Windows installer could not be read: the license was black on dark, and the version had a grey frame around it.
- Removing Sound Ninja from Windows together with its settings left an entry in the registry.
- A sound that was to be linked into a project folder disappeared from the board when the link could not be written. It is copied in instead.
- A copy of a project folder opened while the original still existed kept using the sounds of the original.
- A search found "Café" only with the accent, and names in Japanese and Chinese only now and then.
- A tag that was deleted while it was used as a filter kept hiding sounds.
- More tags on a button than fit were cut off without a sign; now a "+2" stands for the rest, and the text of a tag is dark or light, whichever can be read on its colour.
- Button images of projects saved without embedded images did not show.
- Drag and drop on the soundboard stopped working after a tab switch when the tab transition was "Fade" or "Buttons one by one".
- A sound dragged into another group, or out of a group, only landed there when it was dropped near the edge of a button; over the middle of a button nothing happened. This also made moving several selected sounds look broken.
- "Add group" on a sound put every sound after it into the new group as well. The new group now holds only the sound it was made from.
- The gaps between the buttons of a group showed a grab cursor although nothing could be dragged there. Only a group's name shows it, and only while reordering is allowed.
- After a pick from a list such as "Move to tab…", the list kept showing the pick instead of going back to its title.
- Switches and lists in the settings had no name for screen readers.
- A setting changed while the settings were open (from the menu, another window or by opening a project) could show its old value.
- While a shortcut was being recorded in the settings, the app's own shortcuts still fired: Ctrl+S saved, and the search shortcut could not be recorded.
- The navbar, tab and project list buttons could not be reached with the keyboard, and the icon buttons had no name for screen readers when tooltips were switched off.
- "Opening project" could stay on screen after the project had opened, with the board behind it blocked.
- An autosave that fired while another project was being opened could write the new board into the old project's file.
- A project file that could not be read for a harmless reason (locked, a read error) was replaced by its older backup.
- Saving as a copy removed the target file before the copy was complete; a failed copy left nothing behind.
- Trimming or cutting a recording with a start past its end crashed the app.
- A damaged entry in the GIF cache crashed the app.
- Importing a soundboard ZIP could unpack an unlimited amount of data; exporting could leave a half-written ZIP.
- The recorder could wait inside the audio device's callback. It never does now; audio it could not keep is counted and reported.
- Buttons triggered from the web UI did not reach the desktop.
- Names of sounds taken from file names showed doubled spaces and split acronyms ("U S B").
- AppImage: file permissions after extraction.
- Web UI: with two browsers connected, a command sent by one could be answered to the other or not at all.
- Web UI: a tab whose name is a number broke the board for browsers that connected afterwards.
- "Open Themes Folder" and "Open Projects Folder" did nothing in the title bar menu, and in the native menu opened the default folders instead of the ones set in the settings.
- Jumping to a position in a sound that was still loading could swap the left and right channel.
- A global sound shortcut that could not be registered (taken by another program) kept the ones after it from working.
- Stem separation closed the whole app on computers without ONNX Runtime, a library the packages did not bring along. It is part of the app now.
- Stem separation closed the whole app after the first seconds of almost every recording.
- Stem separation with BS-RoFormer is two to six times as fast on the processor. A clip of 2 seconds takes about 9 seconds instead of 52 on a laptop with 8 cores, and its quality does not suffer.
- Stem separation adapts to the memory that is free: about 2.5 GB are enough for BS-RoFormer now, up to 8.8 GB are used when there is plenty. With less than that, the app says so before it starts and asks whether to go on. Afterwards it gives all of that memory back, which it used to keep until the app was closed.
- Every time a recording was played in the Record Editor, a copy of it stayed on the disk.
- The playhead of the Record Editor jumped to the start when a sound on the board ended.
- A tooltip whose text changed while it was open could run out of the window.
- Web UI: choosing a theme there changed nothing.
- Some buttons, such as those of the Record Editor, were in the system's font.
- Web UI: on a narrow screen the list of settings was cut off on the right.
- Stem separation: on recordings that are not 44.1 kHz, "music only" failed, and the result was shifted by a few milliseconds.
- Record Editor: deleting an empty selection threw away the step that Undo would have taken back.
- Recording from an ASIO device no longer talks to the driver while the output or the settings page does.
- Import on Linux: two files whose names differ only in upper and lower case counted as the same file.
- Settings: the largest size of one cached sound can no longer be set above the size of the whole cache.
- GIF downloads follow a redirect only to the same providers over HTTPS, and stop at the size limit while loading instead of after.
