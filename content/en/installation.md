---
title: Installation
description: Install SoundNinja on Windows, macOS, or Linux.
order: 2
---

# Installation

Grab a build from the [Download page](/download) or from [GitHub Releases](https://github.com/marcus-universe/SoundNinja/releases/latest). SoundNinja is in early development, so treat builds as beta.

## Windows

- **Installer (.exe)** for 64-bit Windows 10 or newer
- The installer uses a dark theme. Pick a language during setup — SoundNinja remembers it on the next launch.
- If SmartScreen appears, choose **More info → Run anyway**.

Run the installer, then launch SoundNinja from the Start menu.

## macOS

- **.dmg** for macOS 10.15 or newer, one per chip: Apple Silicon (M-series) or Intel
- If macOS blocks the first launch, open **System Settings → Privacy & Security** and choose **Open Anyway**.

Open the disk image and drag Sound Ninja to Applications.

## Linux

Pick the guide for your distribution:

- [Ubuntu / Debian](/docs/linux-ubuntu) — `.deb` package
- [Arch Linux](/docs/linux-arch) — prebuilt `pacman` package
- [Fedora](/docs/linux-fedora) — AppImage
- [NixOS](/docs/linux-nixos) — AppImage through `appimage-run`
- [SteamOS](/docs/linux-steamos) — AppImage for Steam Deck and Steam Frame

Any other distro: take the **AppImage**. Builds exist for x86_64 and ARM64, the `.deb` also for ARMv7. SoundNinja needs PipeWire or PulseAudio for sound.

## Updates

In the app, open **Help → Check for Updates**. You can also let SoundNinja check on startup in Settings.

## Build from source

Need a custom build? Clone [the repo](https://github.com/marcus-universe/SoundNinja), install [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), then:

```bash
bun install
bun run tauri:serve
```

`npm`, `pnpm`, or `deno` work too. Production build: `bun run tauri:build`.

**Windows only:** every Windows compile includes ASIO via the [Steinberg ASIO SDK](https://www.steinberg.net/asiosdk). Run `bun run setup:asio` once (SDK is not in git). Linux and macOS use PipeWire / Core Audio — skip that step. Full notes: [build-from-source.md](https://github.com/marcus-universe/SoundNinja/blob/main/docs/build-from-source.md).
