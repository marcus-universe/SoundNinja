---
title: Arch Linux
description: Install SoundNinja on Arch Linux and derivatives with the prebuilt pacman package.
order: 2.2
parent: installation
---

# Install on Arch Linux

Prebuilt `soundninja-bin` packages for `x86_64` and `aarch64` ship with every GitHub release. They are not on aur.archlinux.org yet, so `yay -S soundninja-bin` will not find them.

## Requirements

- Arch Linux or a derivative such as Manjaro or EndeavourOS
- PipeWire or PulseAudio for sound
- `pacman` installs the dependencies for you: `webkit2gtk-4.1`, `gtk3`, `libayatana-appindicator`, `alsa-lib`, `libpipewire`, `libpulse`

## Install

1. Download the package for your CPU from the [Download page](/download?os=linux&distro=arch).
2. Install it with `pacman`:

   ```bash
   cd ~/Downloads
   sudo pacman -U ./soundninja-bin-*.pkg.tar.*
   ```

3. Start **Sound Ninja** from the app menu, or run `soundninja` in a terminal.

## Install from the terminal

This fetches the latest package for your CPU and installs it in one go:

```bash
arch=$(uname -m)   # x86_64 or aarch64
url=$(curl -fsSL https://api.github.com/repos/marcus-universe/SoundNinja/releases/latest \
  | grep -oE 'https://[^"]+/soundninja-bin-[^"]+-'"${arch}"'\.pkg\.tar\.(zst|xz)' | head -n1)
curl -fLO "$url"
sudo pacman -U ./soundninja-bin-*-"${arch}".pkg.tar.*
```

## Build with makepkg

Every release also carries the AUR source tarball `soundninja-aur-<version>.tar.gz` with the `PKGBUILD`. Download it from the release page, then:

```bash
mkdir -p soundninja-bin && tar xf soundninja-aur-*.tar.gz -C soundninja-bin
cd soundninja-bin && makepkg -si
```

## Update

Install the newer package the same way. `pacman -U` upgrades in place and keeps your settings.

## Uninstall

```bash
sudo pacman -R soundninja-bin
```

Your settings stay in `~/.local/share/com.soundninja.dev`. Delete that folder too for a clean removal.

## Troubleshooting

- **The window stays white:** update to the latest release first. If it still happens, put `WEBKIT_DISABLE_DMABUF_RENDERER=1` in front of the start command and [tell us](https://github.com/marcus-universe/SoundNinja/issues).

Not every distro is tested yet. Found a problem? [Open an issue](https://github.com/marcus-universe/SoundNinja/issues).
