---
title: Installation
description: Installe SoundNinja sur Windows, macOS ou Linux.
order: 2
---

# Installation

Récupère un build sur la [page Télécharger](/download) ou sur [GitHub Releases](https://github.com/marcus-universe/SoundNinja/releases/latest). SoundNinja est en développement précoce — traite les builds comme des bêtas.

## Windows

- **Installateur (.exe)** pour Windows 10 64 bits ou plus récent
- L’installateur a un thème sombre. Choisis une langue pendant l’installation — SoundNinja s’en souvient au prochain lancement.
- Si SmartScreen apparaît, choisis **Informations complémentaires → Exécuter quand même**.

Lance l’installateur, puis ouvre SoundNinja depuis le menu Démarrer.

## macOS

- **.dmg** pour macOS 10.15 ou plus récent, un par puce : Apple Silicon (série M) ou Intel
- Si macOS bloque le premier lancement, ouvre **Réglages Système → Confidentialité et sécurité** et choisis **Ouvrir quand même**.

Ouvre l’image disque et glisse Sound Ninja dans Applications.

## Linux

Choisis le guide de ta distribution :

- [Ubuntu / Debian](/docs/linux-ubuntu) — paquet `.deb`
- [Arch Linux](/docs/linux-arch) — paquet `pacman` précompilé
- [Fedora](/docs/linux-fedora) — AppImage
- [NixOS](/docs/linux-nixos) — AppImage via `appimage-run`
- [SteamOS](/docs/linux-steamos) — AppImage pour Steam Deck et Steam Frame

Pour toute autre distro, prends l’**AppImage**. Des builds existent pour x86_64 et ARM64, le `.deb` aussi pour ARMv7. SoundNinja a besoin de PipeWire ou PulseAudio pour le son.

## Mises à jour

Dans l’app, ouvre **Aide → Rechercher les mises à jour**. Tu peux aussi laisser SoundNinja vérifier au démarrage dans les Paramètres.

## Compiler depuis les sources

Besoin d’un build custom ? Clone [le repo](https://github.com/marcus-universe/SoundNinja), installe les [prérequis Tauri](https://v2.tauri.app/start/prerequisites/), puis :

```bash
bun install
bun run tauri:serve
```

`npm`, `pnpm` ou `deno` marchent aussi. Build de production : `bun run tauri:build`.

**Windows uniquement :** chaque compile Windows inclut ASIO via le [Steinberg ASIO SDK](https://www.steinberg.net/asiosdk). Lance `bun run setup:asio` une fois (SDK pas dans git). Linux et macOS utilisent PipeWire / Core Audio — ignore cette étape. Détails : [build-from-source.md](https://github.com/marcus-universe/SoundNinja/blob/main/docs/build-from-source.md).
