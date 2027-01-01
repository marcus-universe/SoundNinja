---
title: Organizing Sounds
description: Tags, filters, tabs, groups, sort, multi-select, volume, and hotkeys.
order: 4
---

# Organizing Sounds

SoundNinja is built for large libraries. Use **tags and filters**, tabs, search, multi-select, and hotkeys so the clip you need is one click (or one key) away.

## Tabs

- Add a tab with **Add tab**. Give it a color so you can scan the bar fast.
- The **All** view shows every sound across tabs.
- A sound can belong to **one or more tabs**. Right-click a sound and use **Move to tab** to assign it.

Tab transitions live in **Settings → Appearance → Interface**: Slide, Fade, Buttons one by one, or None.

![The Memes tab with the groups Classics and Animals](/docs/tabs.webp)

## Groups

A group is a frame with a name for sounds that belong together.

- Right-click empty board space to **Add group**. Right-click its name to rename, color or remove it.
- Drag a group by its name; its sounds move with it. Drop sounds in or out of it.
- Set the border color, name color, background color and button alignment, or use the tab's default.

### Side by side

Pull the right edge of a group to make it narrower. The other groups fill the space beside it without gaps. A double click on the edge goes back to automatic. The same is in the right-click menu under **Width**. On a narrow window or a phone, groups stand below each other.

### Fold

Click the name of a group to fold it, and click again to open it. A folded group still shows how many sounds it holds and whether one of them is playing. Drag a sound over it, and it opens. **Collapse all groups** and **Expand all groups** are in the right-click menu. The project remembers what is folded.

## Tags

Tags cut across tabs. A sound can have several, and their names show on the buttons.

1. Open **Search** in the sidebar. The filters open beside the board.
2. Press **Edit tags**, then add, rename, recolor or delete tags. **Done** closes the list.
3. Right-click a sound → **Tags** and tick the ones it should have.

![The tag editor beside the board](/docs/tags.webp)

You can hide the names on the buttons in **Settings → Appearance → Buttons** (**Show tag badges**).

How to filter by tag, by file type and how to sort the board: [Search and filters](/docs/search).

## Reorder

Turn on drag-and-drop in **Settings → Controls → Behavior** (**Allow drag reordering**). Then drag sounds and groups into place. Reorder applies in **Custom order**.

### Place buttons freely

Turn on **Place buttons freely** in **Settings → Controls → Behavior**. Buttons then stay where you drop them, and every group keeps its own arrangement.

- A button snaps to its neighbors while you drag. Hold **Alt** to switch that off.
- Pull the bottom edge of a group to set its height. A double click goes back to automatic.
- Right-click empty board space → **Line up buttons again** puts them back into rows.

Places and heights are saved in the project. Switch the setting off and the buttons line up as before; switch it on again and they return to their places. While you search, and in the web UI, buttons stand in rows.

### Narrower buttons

Turn on **Fit button width to the name** in **Settings → Appearance → Buttons**. Buttons with a short name shrink instead of leaving empty space beside it.

## Multi-select

No mode to switch on first. Hold a key and click:

- **Ctrl+click** (**Cmd+click** on macOS) adds or removes one sound
- **Shift+click** selects everything from the last sound to this one
- With the keyboard, **Ctrl+Enter** and **Shift+Enter** do the same on the focused sound
- Click empty board space to clear the selection. Multi-select ends by itself

The **Multi-select** button in the navbar still works. Multi-select then stays on until you press **Done**, a plain click toggles a sound, and you can drag a **marquee** on empty board space.

### Change several at once

**Right-click one of the selected sounds.** The menu shows how many are selected, and what you choose applies to all of them: volume, loop, tabs, tags, group, colors, background image, and removing. A dash in place of a check mark means only some of them have that tab or tag.

**Rename** opens one window for all of them:

- **One by one**: a field per sound, **Enter** goes to the next
- **Numbered**: one name, counted up in board order, such as "Drum 1", "Drum 2", "Drum 3"

Each change is a single undo step. A right-click on a sound outside the selection changes only that one.

The bulk bar shows the count, plus **Color**, **Move to tab…**, **Move to group…**, **Delete**, and **Done**.

In multi-select, each button shows an **8-character ID chip**. Right-click the chip to copy it, as long as the sound is not one of several selected.

## Per-sound volume

Right-click a sound → **Volume**. Drag the slider from 0% to 100%. **Double-click** the slider to reset to 100%.

This stacks with the master output volume in Settings.

## Hotkeys and sound IDs

Every sound has an 8-character ID. Copy it from the button context menu (**Copy ID**) or the multi-select ID chip.

Open **Settings → Controls → Sound triggers** to bind a key to a sound ID. Global hotkeys are optional. **Assign hotkey** on the context menu jumps there with the ID prefilled.

The same ID is what [Bitfocus Companion](/docs/remote-control) uses to trigger a clip.

## Background images and colors

Right-click a sound to set per-button colors or a background image. That is separate from the [Theme Creator](/docs/theme-editor), which styles the whole board.

The picker is a **Background image** dialog (PNG, JPEG, GIF, WebP):

- **Local files** — add folders, pick a single file, search filenames, preview the grid, or remove a folder from the library
- **GifSnap** — search online GIFs with no API key. The first visit asks you to accept GifSnap requests; search results are cached to cut traffic. See [GifSnap](https://gifsnap.com).
- **KLIPY** — search online GIFs. Set your own API key in **Settings → General → Integrations**. The key is not stored in project files.

After you pick an image, pan and crop it on the button.

## Remove duplicates

The same file on two buttons takes up space twice. **File → Find Duplicate Sounds** compares the content of all sound files, not their names.

1. For every group of identical files, choose the button that stays.
2. Press **Merge**. The button now appears in every tab and group the others were in, with their tags and shortcuts.

In a [folder project](/docs/folder-projects) the extra files move to the `.trash` folder and links take their place. In other projects your files stay as they are. **Undo** brings everything back.

![The dialog lists two pairs of identical files and marks the button that stays](/docs/duplicates.webp)
