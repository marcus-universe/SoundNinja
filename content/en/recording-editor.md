---
title: Recording Editor
description: Capture mic or PC audio, edit the clip, and drop it on your board.
order: 6
---

# Recording Editor

Record a clip inside SoundNinja, trim it, then import it onto a tab or save it as a file. Open the editor with the **Record** button in the player bar.

![A recording in the Record Editor with a selection and two staged clips](/docs/record-editor.webp)

## Choose an input

In **Settings → Audio**:

- **Input Devices** — microphone
- **Output Devices (PC Audio)** — loopback of what your PC is playing
- **Input volume** — capture gain from 0% to 200%

The Record button uses the device you pick here.

## Edit the take

- Drag across the waveform to select a part, click to place the playhead, scroll to zoom. Below it the whole recording is shown in small.
- **Full screen** (F) leaves only the waveform and its tools.
- Keys: Space plays, I and O set the start and the end of the selection, the arrow keys move the playhead.
- Trim to the selection or delete it, normalize, reduce noise.
- Undo and redo, several steps back.

## Save or import

1. Add the whole recording or a selection to the list of clips and give each clip a name.
2. Pick a tab and a group below the list. **New tab…** and **New group…** make one on the way.
3. Press **Import**.

**Save as file…** writes a recording, a selection or a clip to a WAV file instead. Nothing is added to the board.

## Stem separation (optional)

Official Windows, macOS, and Linux release builds ship the **stems** feature. The Record Editor can keep **vocals** or **music** using BS-RoFormer.

Open **Stems** and choose what to keep. A bar shows how far it is and about how long the rest takes, **Cancel** stops it. It needs about 2.5 GB of free memory and uses more for better results when there is plenty.

The model is about 158 MB and is **not** bundled with the installer. Download it from **Settings → Performance & storage → Stem separation**, or accept the first-run prompt. The Windows installer can also offer to download the model on first launch.

Custom source builds need an extra flag (`tauri:serve:stems` / `tauri:build:stems`).
