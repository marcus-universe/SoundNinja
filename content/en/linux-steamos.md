---
title: SteamOS
description: Run SoundNinja on a Steam Deck or another SteamOS device with the AppImage.
order: 2.5
parent: installation
---

# Install on SteamOS

SteamOS keeps its system partition read-only, and system updates remove packages installed with `pacman`. Use the AppImage: it lives in your home folder and survives updates.

## Requirements

- Steam Deck (x86_64) or an ARM device such as Steam Frame (ARM64)
- Desktop Mode for the installation

## Install

1. Hold the power button and choose **Switch to Desktop**.
2. Download the AppImage from the [Download page](/download?os=linux&distro=steamos): x86_64 for Steam Deck, ARM64 for Steam Frame.
3. Make it executable. In Dolphin: right-click the file, then **Properties → Permissions → Is executable**. Or in Konsole:

   ```bash
   chmod +x ~/Downloads/soundninja-linux-*.AppImage
   ```

4. Double-click the file to start SoundNinja.

## Use it in Gaming Mode

Move the AppImage to a permanent folder such as `~/Applications` first. Steam stores the path.

1. In Desktop Mode, open Steam and choose **Games → Add a Non-Steam Game to My Library**.
2. Click **Browse**, pick the AppImage, and confirm.
3. Back in Gaming Mode, SoundNinja sits under **Library → Non-Steam**.

## Update

Download the newer AppImage and replace the old file. Keep the file name, so the Steam shortcut still works.

## Uninstall

Delete the AppImage and remove the shortcut from your Steam library. Your settings stay in `~/.local/share/com.soundninja.dev`. Delete that folder too for a clean removal.

## Troubleshooting

- **FUSE error at start:** add `--appimage-extract-and-run` to the command. It unpacks the app to a temporary folder instead of mounting it.
- **The window stays white:** update to the latest release first. If it still happens, put `WEBKIT_DISABLE_DMABUF_RENDERER=1` in front of the start command and [tell us](https://github.com/marcus-universe/SoundNinja/issues).

Not every distro is tested yet. Found a problem? [Open an issue](https://github.com/marcus-universe/SoundNinja/issues).
