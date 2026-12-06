---
title: Fedora
description: Run SoundNinja on Fedora with the AppImage.
order: 2.3
parent: installation
---

# Install on Fedora

There is no RPM yet. On Fedora, SoundNinja runs as an AppImage: one file, no installation. It works on Workstation and on Atomic desktops such as Silverblue and Kinoite.

## Requirements

- A current Fedora release
- PipeWire or PulseAudio for sound
- CPU: x86_64 or ARM64 (`aarch64`)

## Install

1. Download the AppImage for your CPU from the [Download page](/download?os=linux&distro=fedora).
2. Make it executable and start it:

   ```bash
   cd ~/Downloads
   chmod +x soundninja-linux-*.AppImage
   ./soundninja-linux-*.AppImage
   ```

3. Move the file somewhere permanent, for example `~/Applications`. The AppImage is the app.

## Add it to the app menu

An AppImage does not create a launcher by itself. [Gear Lever](https://flathub.org/apps/it.mijorus.gearlever) from Flathub adds one and keeps your AppImages in one folder.

## Update

Download the newer AppImage and replace the old file.

## Uninstall

Delete the AppImage. Your settings stay in `~/.local/share/com.soundninja.dev`. Delete that folder too for a clean removal.

## Troubleshooting

- **FUSE error at start:** add `--appimage-extract-and-run` to the command. It unpacks the app to a temporary folder instead of mounting it.
- **The window stays white:** update to the latest release first. If it still happens, put `WEBKIT_DISABLE_DMABUF_RENDERER=1` in front of the start command and [tell us](https://github.com/marcus-universe/SoundNinja/issues).

To fix the FUSE error for good, install the FUSE 2 library:

```bash
sudo dnf install fuse-libs
```

Not every distro is tested yet. Found a problem? [Open an issue](https://github.com/marcus-universe/SoundNinja/issues).
