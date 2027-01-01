---
title: Installation
description: Install SoundNinja on Windows, macOS, or Linux.
order: 2
---

# Installation

Grab a build from the [Download page](/download) or from [GitHub Releases](https://github.com/marcus-universe/SoundNinja/releases/latest). SoundNinja is in early development, so treat builds as beta.

## Windows

One installer (.exe) for 64-bit Windows 10 or newer. See the [Windows guide](/docs/windows).

## macOS

A .dmg for macOS 10.15 or newer, one per chip: Apple Silicon or Intel. See the [macOS guide](/docs/macos).

## Linux

Pick the guide for your distribution:

- [Ubuntu / Debian](/docs/linux-ubuntu) — `.deb` package
- [Arch Linux](/docs/linux-arch) — prebuilt `pacman` package
- [Fedora](/docs/linux-fedora) — AppImage
- [NixOS](/docs/linux-nixos) — AppImage through `appimage-run`
- [SteamOS](/docs/linux-steamos) — AppImage for Steam Deck and Steam Frame

Any other distro: take the **AppImage**. Builds exist for x86_64 and ARM64, the `.deb` also for ARMv7. SoundNinja needs PipeWire or PulseAudio for sound.

The install scripts in these guides ask at the end whether you want the optional AI models for stem separation and voice search. Each comes with its size and a link to its page on Hugging Face; press Enter for none. You can add or remove them later in the settings. To be asked again:

```bash
curl -fsSL https://soundninja.marcus-universe.com/install/models.sh | sh
```

## Updates

In the app, open **Help → Check for Updates**. You can also let SoundNinja check on startup in Settings.

## Build from source

Need a custom build? Clone [the repo](https://github.com/marcus-universe/SoundNinja), install [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), then:

```bash
npm ci
npm run tauri:serve
```

Production build: `npm run tauri:build`.

**Windows only:** every Windows compile includes ASIO via the [Steinberg ASIO SDK](https://www.steinberg.net/asiosdk). Run `npm run setup:asio` once (SDK is not in git). Linux and macOS use PipeWire / Core Audio — skip that step. Full notes: [build-from-source.md](https://github.com/marcus-universe/SoundNinja/blob/main/docs/build-from-source.md).
