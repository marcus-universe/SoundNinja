---
title: Ubuntu / Debian
description: Installer SoundNinja sur Ubuntu, Debian et leurs dérivées avec le paquet .deb.
order: 2.1
parent: installation
---

# Installation sur Ubuntu / Debian

SoundNinja fournit un paquet `.deb` pour Ubuntu, Debian et les distros qui en dérivent, comme Linux Mint et Pop!_OS.

## Prérequis

- Ubuntu 22.04 ou plus récent, Debian 12 ou plus récent. L’app a besoin de WebKitGTK 4.1, absent des versions plus anciennes.
- PipeWire ou PulseAudio pour le son
- Processeur : x86_64 (`amd64`), ARM64 (`arm64`) ou ARMv7 (`armhf`). `uname -m` t’indique lequel tu as.

## Installer

1. Télécharge le `.deb` pour ton processeur depuis la [page de téléchargement](/download?os=linux&distro=ubuntu).
2. Installe-le avec `apt`. Il récupère `libwebkit2gtk-4.1-0` et `libgtk-3-0` pour toi :

   ```bash
   cd ~/Downloads
   sudo apt install ./soundninja-linux-*.deb
   ```

3. Lance **Sound Ninja** depuis le menu des applications, ou tape `soundninja` dans un terminal.

## Mettre à jour

Télécharge le nouveau `.deb` et relance la même commande `apt install`. Elle remplace la version installée et garde tes réglages.

## Désinstaller

```bash
sudo apt remove sound-ninja
```

Tes réglages restent dans `~/.local/share/com.soundninja.dev`. Supprime aussi ce dossier pour tout enlever.

## Dépannage

- **`apt` ne trouve pas `libwebkit2gtk-4.1-0` :** ta version est trop ancienne. Passe à Ubuntu 22.04 / Debian 12 ou plus récent.
- **Pas de son :** vérifie que PipeWire ou PulseAudio tourne, puis choisis la sortie audio dans les réglages de SoundNinja.
- **La fenêtre reste blanche :** passe d’abord à la dernière version. Si ça continue, place `WEBKIT_DISABLE_DMABUF_RENDERER=1` devant la commande de lancement et [préviens-nous](https://github.com/marcus-universe/SoundNinja/issues).

Toutes les distros ne sont pas encore testées. Un souci ? [Ouvre une issue](https://github.com/marcus-universe/SoundNinja/issues).
