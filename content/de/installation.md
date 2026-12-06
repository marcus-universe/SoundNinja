---
title: Installation
description: SoundNinja unter Windows, macOS oder Linux installieren.
order: 2
---

# Installation

Hol dir einen Build von der [Download-Seite](/download) oder von [GitHub Releases](https://github.com/marcus-universe/SoundNinja/releases/latest). SoundNinja ist in früher Entwicklung — behandle Builds als Beta.

## Windows

- **Installer (.exe)** für 64-Bit-Windows 10 oder neuer
- Der Installer ist dunkel. Sprache beim Setup wählen — SoundNinja merkt sie beim nächsten Start.
- Meldet sich SmartScreen: **Weitere Informationen → Trotzdem ausführen** wählen.

Installer starten, dann SoundNinja über das Startmenü öffnen.

## macOS

- **.dmg** für macOS 10.15 oder neuer, je eine pro Chip: Apple Silicon (M-Serie) oder Intel
- Blockiert macOS den ersten Start: **Systemeinstellungen → Datenschutz & Sicherheit** öffnen und **Dennoch öffnen** wählen.

Disk-Image öffnen und Sound Ninja nach Programme ziehen.

## Linux

Wähle die Anleitung für deine Distribution:

- [Ubuntu / Debian](/docs/linux-ubuntu) — `.deb`-Paket
- [Arch Linux](/docs/linux-arch) — fertiges `pacman`-Paket
- [Fedora](/docs/linux-fedora) — AppImage
- [NixOS](/docs/linux-nixos) — AppImage über `appimage-run`
- [SteamOS](/docs/linux-steamos) — AppImage für Steam Deck und Steam Frame

Jede andere Distro: nimm das **AppImage**. Builds gibt es für x86_64 und ARM64, die `.deb` auch für ARMv7. SoundNinja braucht PipeWire oder PulseAudio für den Ton.

## Updates

In der App: **Hilfe → Nach Updates suchen**. Optional prüft SoundNinja beim Start in den Einstellungen.

## Aus dem Quellcode bauen

Eigenen Build? [Repo klonen](https://github.com/marcus-universe/SoundNinja), [Tauri-Voraussetzungen](https://v2.tauri.app/start/prerequisites/) installieren, dann:

```bash
bun install
bun run tauri:serve
```

`npm`, `pnpm` oder `deno` gehen auch. Produktionsbuild: `bun run tauri:build`.

**Nur Windows:** jeder Windows-Compile enthält ASIO über das [Steinberg ASIO SDK](https://www.steinberg.net/asiosdk). Einmal `bun run setup:asio` (SDK nicht im Git). Linux und macOS nutzen PipeWire / Core Audio — diesen Schritt überspringen. Details: [build-from-source.md](https://github.com/marcus-universe/SoundNinja/blob/main/docs/build-from-source.md).
