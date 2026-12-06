---
title: SteamOS
description: Utiliser SoundNinja sur un Steam Deck ou un autre appareil SteamOS avec l’AppImage.
order: 2.5
parent: installation
---

# Installation sur SteamOS

SteamOS garde sa partition système en lecture seule, et les mises à jour système suppriment les paquets installés avec `pacman`. Prends l’AppImage : elle vit dans ton dossier personnel et survit aux mises à jour.

## Prérequis

- Steam Deck (x86_64) ou un appareil ARM comme le Steam Frame (ARM64)
- Le mode Bureau pour l’installation

## Installer

1. Maintiens le bouton d’alimentation et choisis **Passer au bureau**.
2. Télécharge l’AppImage depuis la [page de téléchargement](/download?os=linux&distro=steamos) : x86_64 pour le Steam Deck, ARM64 pour le Steam Frame.
3. Rends-la exécutable. Dans Dolphin : clic droit sur le fichier, puis **Propriétés → Droits d’accès → Est exécutable**. Ou dans Konsole :

   ```bash
   chmod +x ~/Downloads/soundninja-linux-*.AppImage
   ```

4. Double-clique sur le fichier pour lancer SoundNinja.

## L’utiliser en mode Jeu

Déplace d’abord l’AppImage dans un dossier durable comme `~/Applications`. Steam enregistre le chemin.

1. En mode Bureau, ouvre Steam et choisis **Jeux → Ajouter un jeu non Steam à ma bibliothèque**.
2. Clique sur **Parcourir**, choisis l’AppImage et valide.
3. De retour en mode Jeu, SoundNinja se trouve dans **Bibliothèque → Non Steam**.

## Mettre à jour

Télécharge la nouvelle AppImage et remplace l’ancien fichier. Garde le même nom de fichier pour que le raccourci Steam continue de fonctionner.

## Désinstaller

Supprime l’AppImage et retire le raccourci de ta bibliothèque Steam. Tes réglages restent dans `~/.local/share/com.soundninja.dev`. Supprime aussi ce dossier pour tout enlever.

## Dépannage

- **Erreur FUSE au lancement :** ajoute `--appimage-extract-and-run` à la commande. L’app est alors décompressée dans un dossier temporaire au lieu d’être montée.
- **La fenêtre reste blanche :** passe d’abord à la dernière version. Si ça continue, place `WEBKIT_DISABLE_DMABUF_RENDERER=1` devant la commande de lancement et [préviens-nous](https://github.com/marcus-universe/SoundNinja/issues).

Toutes les distros ne sont pas encore testées. Un souci ? [Ouvre une issue](https://github.com/marcus-universe/SoundNinja/issues).
