---
title: Installation
description: Installe SoundNinja sur Windows, macOS ou Linux.
order: 2
---

# Installation

Récupère un build sur la [page Télécharger](/download) ou sur [GitHub Releases](https://github.com/marcus-universe/SoundNinja/releases/latest). SoundNinja est en développement précoce — traite les builds comme des bêtas.

## Windows

Un installateur (.exe) pour Windows 10 64 bits ou plus récent. Voir le [guide Windows](/docs/windows).

## macOS

Un .dmg pour macOS 10.15 ou plus récent, un par puce : Apple Silicon ou Intel. Voir le [guide macOS](/docs/macos).

## Linux

Choisis le guide de ta distribution :

- [Ubuntu / Debian](/docs/linux-ubuntu) — paquet `.deb`
- [Arch Linux](/docs/linux-arch) — paquet `pacman` précompilé
- [Fedora](/docs/linux-fedora) — AppImage
- [NixOS](/docs/linux-nixos) — AppImage via `appimage-run`
- [SteamOS](/docs/linux-steamos) — AppImage pour Steam Deck et Steam Frame

Pour toute autre distro, prends l’**AppImage**. Des builds existent pour x86_64 et ARM64, le `.deb` aussi pour ARMv7. SoundNinja a besoin de PipeWire ou PulseAudio pour le son.

Les scripts d’installation de ces guides demandent à la fin si tu veux les modèles d’IA facultatifs pour la séparation de stems et la recherche vocale. Chacun est affiché avec sa taille et un lien vers sa page Hugging Face ; appuie sur Entrée pour n’en prendre aucun. Tu peux les ajouter ou les supprimer plus tard dans les paramètres. Pour reposer la question :

```bash
curl -fsSL https://soundninja.marcus-universe.com/install/models.sh | sh
```

## Mises à jour

Dans l’app, ouvre **Aide → Rechercher les mises à jour**. Tu peux aussi laisser SoundNinja vérifier au démarrage dans les Paramètres.

## Compiler depuis les sources

Besoin d’un build custom ? Clone [le repo](https://github.com/marcus-universe/SoundNinja), installe les [prérequis Tauri](https://v2.tauri.app/start/prerequisites/), puis :

```bash
npm ci
npm run tauri:serve
```

Build de production : `npm run tauri:build`.

**Windows uniquement :** chaque compile Windows inclut ASIO via le [Steinberg ASIO SDK](https://www.steinberg.net/asiosdk). Lance `npm run setup:asio` une fois (SDK pas dans git). Linux et macOS utilisent PipeWire / Core Audio — ignore cette étape. Détails : [build-from-source.md](https://github.com/marcus-universe/SoundNinja/blob/main/docs/build-from-source.md).
