# Changelog

What changed for people who use Sound Ninja, newest first. Versions follow [semantic versioning](https://semver.org/); the format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

Releases up to 0.8.1 are described on the [releases page](https://github.com/marcus-universe/SoundNinja/releases).

## Unreleased

### Added

- The navbar shows what is happening to the open project: unsaved changes, a save in progress with its step and percentage, "Saved", and a failed save with a way to try again. The window title carries a dot while there are unsaved changes.
- Opening a project, Save As, and soundboard export and import show a dialog with the current step and a progress bar.
- When a project file was changed by another program or a second Sound Ninja since it was opened, saving asks what to do: overwrite, save as a copy, or reload.
- When the audio output device is unplugged or switched off, the app says so, and the next sound that is played opens the device again.
- A warning when a backup could not be written, or when an audio file is too large to be stored inside the project.
- Recording from devices that deliver 8-bit, 24-bit or 64-bit samples.
- A recording device that goes away ends the take and keeps what was recorded.
- The whole window can be used with the arrow keys and with a game controller (also a Steam Deck or Steam Frame). The arrow keys move between sounds, tabs, the navbar, the player and the menu bar; F6 jumps from one area to the next. On a controller: D-pad or left stick to move, A to play or press, B to go back, X for the context menu, Y to stop all sounds, LB and RB to switch tabs, LT, RT and the right stick to scroll, View for multi-select, Menu for the settings. The controller is only read while the window has the focus, so it does nothing here while a game is in front.
- Sounds can be moved without a mouse: "Move" in the context menu, then the arrow keys or the D-pad, Enter or A to put the sound down, Escape or B to put it back.
- "Move to group" in a sound's context menu puts the sound into an existing group of the tab, into a new group of its own, or out of every group. With several sounds selected, the bar at the top does the same for all of them.

### Changed

- Opening a project no longer writes to it. A project from an older version is brought up to date by the first save, in one step, with a backup of the file as it was.
- A backup takes the place of a project file only when the file is damaged, and only after asking. A file that is in use by another program is reported and left as it is.
- Quit from the menu and installing an update now go through the same path as closing the window: unsaved changes are saved or asked about first, and a save that is running finishes.
- The web UI and the Companion server check their access tokens in constant time, and the web UI's token comes from the operating system's random source. The web UI can read files only inside the folders the desktop shares with it. A server that is switched off ends the connections it had.
- Wording was revised in all six languages so that one thing has one name, and every message the app can show is translated, including the Record Editor and file dialogs.
- The built-in themes are listed as "Sound Ninja" and "Sound Ninja Light".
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
- All dependencies were updated.

### Fixed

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
- Stem separation: on recordings that are not 44.1 kHz, "music only" failed, and the result was shifted by a few milliseconds.
- Record Editor: deleting an empty selection threw away the step that Undo would have taken back.
- Recording from an ASIO device no longer talks to the driver while the output or the settings page does.
- Import on Linux: two files whose names differ only in upper and lower case counted as the same file.
- Settings: the largest size of one cached sound can no longer be set above the size of the whole cache.
- GIF downloads follow a redirect only to the same providers over HTTPS, and stop at the size limit while loading instead of after.
