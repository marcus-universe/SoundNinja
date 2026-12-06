---
title: Fedora
description: Utiliser SoundNinja sur Fedora avec l’AppImage.
order: 2.3
parent: installation
---

# Installation sur Fedora

Il n’y a pas encore de RPM. Sur Fedora, SoundNinja tourne en AppImage : un seul fichier, aucune installation. Ça marche sur Workstation et sur les bureaux Atomic comme Silverblue et Kinoite.

## Prérequis

- Une version récente de Fedora
- PipeWire ou PulseAudio pour le son
- Processeur : x86_64 ou ARM64 (`aarch64`)

## Installer

1. Télécharge l’AppImage pour ton processeur depuis la [page de téléchargement](/download?os=linux&distro=fedora).
2. Rends-la exécutable et lance-la :

   ```bash
   cd ~/Downloads
   chmod +x soundninja-linux-*.AppImage
   ./soundninja-linux-*.AppImage
   ```

3. Déplace le fichier dans un dossier durable, par exemple `~/Applications`. L’AppImage est l’app.

## L’ajouter au menu des applications

Une AppImage ne crée pas de lanceur toute seule. [Gear Lever](https://flathub.org/apps/it.mijorus.gearlever), sur Flathub, en ajoute un et range tes AppImages dans un seul dossier.

## Mettre à jour

Télécharge la nouvelle AppImage et remplace l’ancien fichier.

## Désinstaller

Supprime l’AppImage. Tes réglages restent dans `~/.local/share/com.soundninja.dev`. Supprime aussi ce dossier pour tout enlever.

## Dépannage

- **Erreur FUSE au lancement :** ajoute `--appimage-extract-and-run` à la commande. L’app est alors décompressée dans un dossier temporaire au lieu d’être montée.
- **La fenêtre reste blanche :** passe d’abord à la dernière version. Si ça continue, place `WEBKIT_DISABLE_DMABUF_RENDERER=1` devant la commande de lancement et [préviens-nous](https://github.com/marcus-universe/SoundNinja/issues).

Pour régler l’erreur FUSE une fois pour toutes, installe la bibliothèque FUSE 2 :

```bash
sudo dnf install fuse-libs
```

Toutes les distros ne sont pas encore testées. Un souci ? [Ouvre une issue](https://github.com/marcus-universe/SoundNinja/issues).
