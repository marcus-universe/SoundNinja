---
title: NixOS
description: Utiliser SoundNinja sur NixOS avec appimage-run.
order: 2.4
parent: installation
---

# Installation sur NixOS

Il n’y a pas encore de paquet Nix ni de flake. NixOS ne peut pas lancer une AppImage directement, faute de chemins de bibliothèques globaux. Passe par `appimage-run`.

## Prérequis

- NixOS avec un canal `nixpkgs` récent
- PipeWire ou PulseAudio pour le son
- Processeur : x86_64 ou ARM64 (`aarch64`)

## Essayer

1. Télécharge l’AppImage pour ton processeur depuis la [page de téléchargement](/download?os=linux&distro=nixos).
2. Lance-la via `appimage-run` :

   ```bash
   cd ~/Downloads
   nix-shell -p appimage-run --run "appimage-run ./soundninja-linux-*.AppImage"
   ```

## Configurer durablement

Ajoute ceci à ton `configuration.nix` (NixOS 24.05 ou plus récent), puis lance `sudo nixos-rebuild switch` :

```nix
programs.appimage = {
  enable = true;
  binfmt = true;
};
```

Ensuite, les AppImages se lancent comme sur n’importe quelle distro :

```bash
cd ~/Downloads
chmod +x soundninja-linux-*.AppImage
./soundninja-linux-*.AppImage
```

## Mettre à jour

Télécharge la nouvelle AppImage et remplace l’ancien fichier.

## Désinstaller

Supprime l’AppImage. Tes réglages restent dans `~/.local/share/com.soundninja.dev`. Supprime aussi ce dossier pour tout enlever.

## Dépannage

- **La fenêtre reste blanche :** passe d’abord à la dernière version. Si ça continue, place `WEBKIT_DISABLE_DMABUF_RENDERER=1` devant la commande de lancement et [préviens-nous](https://github.com/marcus-universe/SoundNinja/issues).
- **Une bibliothèque manque au lancement :** ajoute-la à l’environnement AppImage, par exemple :

```nix
programs.appimage.package = pkgs.appimage-run.override {
  extraPkgs = pkgs: [ pkgs.libpulseaudio ];
};
```

Toutes les distros ne sont pas encore testées. Un souci ? [Ouvre une issue](https://github.com/marcus-universe/SoundNinja/issues).
