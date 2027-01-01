---
title: Installation
description: SoundNinja unter Windows, macOS oder Linux installieren.
order: 2
---

# Installation

Hol dir einen Build von der [Download-Seite](/download) oder von [GitHub Releases](https://github.com/marcus-universe/SoundNinja/releases/latest). SoundNinja ist in früher Entwicklung — behandle Builds als Beta.

## Windows

Ein Installer (.exe) für 64-Bit-Windows 10 oder neuer. Zur [Windows-Anleitung](/docs/windows).

## macOS

Eine .dmg für macOS 10.15 oder neuer, je eine pro Chip: Apple Silicon oder Intel. Zur [macOS-Anleitung](/docs/macos).

## Linux

Wähle die Anleitung für deine Distribution:

- [Ubuntu / Debian](/docs/linux-ubuntu) — `.deb`-Paket
- [Arch Linux](/docs/linux-arch) — fertiges `pacman`-Paket
- [Fedora](/docs/linux-fedora) — AppImage
- [NixOS](/docs/linux-nixos) — AppImage über `appimage-run`
- [SteamOS](/docs/linux-steamos) — AppImage für Steam Deck und Steam Frame

Jede andere Distro: nimm das **AppImage**. Builds gibt es für x86_64 und ARM64, die `.deb` auch für ARMv7. SoundNinja braucht PipeWire oder PulseAudio für den Ton.

Die Installationsskripte in diesen Anleitungen fragen am Ende, ob du die optionalen KI-Modelle für Stem-Trennung und Sprachsuche möchtest. Zu jedem stehen die Größe und ein Link zu seiner Seite auf Hugging Face dabei; Enter lädt keines. In den Einstellungen kannst du sie später laden oder entfernen. Noch einmal fragen lassen:

```bash
curl -fsSL https://soundninja.marcus-universe.com/install/models.sh | sh
```

## Updates

In der App: **Hilfe → Nach Updates suchen**. Optional prüft SoundNinja beim Start in den Einstellungen.

## Aus dem Quellcode bauen

Eigenen Build? [Repo klonen](https://github.com/marcus-universe/SoundNinja), [Tauri-Voraussetzungen](https://v2.tauri.app/start/prerequisites/) installieren, dann:

```bash
npm ci
npm run tauri:serve
```

Produktionsbuild: `npm run tauri:build`.

**Nur Windows:** jeder Windows-Compile enthält ASIO über das [Steinberg ASIO SDK](https://www.steinberg.net/asiosdk). Einmal `npm run setup:asio` (SDK nicht im Git). Linux und macOS nutzen PipeWire / Core Audio — diesen Schritt überspringen. Details: [build-from-source.md](https://github.com/marcus-universe/SoundNinja/blob/main/docs/build-from-source.md).
