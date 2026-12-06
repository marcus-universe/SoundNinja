---
title: Ubuntu / Debian
description: Install SoundNinja on Ubuntu, Debian, and derivatives with the .deb package.
order: 2.1
parent: installation
---

# Install on Ubuntu / Debian

SoundNinja ships a `.deb` package for Ubuntu, Debian, and distros built on them, such as Linux Mint and Pop!_OS.

## Requirements

- Ubuntu 22.04 or newer, Debian 12 or newer. The app needs WebKitGTK 4.1, which older releases do not ship.
- PipeWire or PulseAudio for sound
- CPU: x86_64 (`amd64`), ARM64 (`arm64`), or ARMv7 (`armhf`). `uname -m` tells you which one you have.

## Install

1. Download the `.deb` for your CPU from the [Download page](/download?os=linux&distro=ubuntu).
2. Install it with `apt`. It pulls in `libwebkit2gtk-4.1-0` and `libgtk-3-0` for you:

   ```bash
   cd ~/Downloads
   sudo apt install ./soundninja-linux-*.deb
   ```

3. Start **Sound Ninja** from the app menu, or run `soundninja` in a terminal.

## Update

Download the newer `.deb` and run the same `apt install` command. It replaces the installed version and keeps your settings.

## Uninstall

```bash
sudo apt remove sound-ninja
```

Your settings stay in `~/.local/share/com.soundninja.dev`. Delete that folder too for a clean removal.

## Troubleshooting

- **`apt` cannot find `libwebkit2gtk-4.1-0`:** your release is too old. Upgrade to Ubuntu 22.04 / Debian 12 or newer.
- **No sound:** check that PipeWire or PulseAudio is running, then pick the output device in the SoundNinja settings.
- **The window stays white:** update to the latest release first. If it still happens, put `WEBKIT_DISABLE_DMABUF_RENDERER=1` in front of the start command and [tell us](https://github.com/marcus-universe/SoundNinja/issues).

Not every distro is tested yet. Found a problem? [Open an issue](https://github.com/marcus-universe/SoundNinja/issues).
