---
title: Arch Linux
description: Installer SoundNinja sur Arch Linux et ses dérivées avec le paquet pacman précompilé.
order: 2.2
parent: installation
---

# Installation sur Arch Linux

Des paquets `soundninja-bin` précompilés pour `x86_64` et `aarch64` accompagnent chaque release GitHub. Ils ne sont pas encore sur aur.archlinux.org, donc `yay -S soundninja-bin` ne les trouvera pas.

## Prérequis

- Arch Linux ou une dérivée comme Manjaro ou EndeavourOS
- PipeWire ou PulseAudio pour le son
- `pacman` installe les dépendances pour toi : `webkit2gtk-4.1`, `gtk3`, `libayatana-appindicator`, `alsa-lib`, `libpipewire`, `libpulse`

## Installer

1. Télécharge le paquet pour ton processeur depuis la [page de téléchargement](/download?os=linux&distro=arch).
2. Installe-le avec `pacman` :

   ```bash
   cd ~/Downloads
   sudo pacman -U ./soundninja-bin-*.pkg.tar.*
   ```

3. Lance **Sound Ninja** depuis le menu des applications, ou tape `soundninja` dans un terminal.

## Installer depuis le terminal

Ceci récupère le dernier paquet pour ton processeur et l’installe d’un coup :

```bash
arch=$(uname -m)   # x86_64 or aarch64
url=$(curl -fsSL https://api.github.com/repos/marcus-universe/SoundNinja/releases/latest \
  | grep -oE 'https://[^"]+/soundninja-bin-[^"]+-'"${arch}"'\.pkg\.tar\.(zst|xz)' | head -n1)
curl -fLO "$url"
sudo pacman -U ./soundninja-bin-*-"${arch}".pkg.tar.*
```

## Compiler avec makepkg

Chaque release contient aussi l’archive source AUR `soundninja-aur-<version>.tar.gz` avec le `PKGBUILD`. Télécharge-la depuis la page de la release, puis :

```bash
mkdir -p soundninja-bin && tar xf soundninja-aur-*.tar.gz -C soundninja-bin
cd soundninja-bin && makepkg -si
```

## Mettre à jour

Installe le nouveau paquet de la même façon. `pacman -U` met à jour sur place et garde tes réglages.

## Désinstaller

```bash
sudo pacman -R soundninja-bin
```

Tes réglages restent dans `~/.local/share/com.soundninja.dev`. Supprime aussi ce dossier pour tout enlever.

## Dépannage

- **La fenêtre reste blanche :** passe d’abord à la dernière version. Si ça continue, place `WEBKIT_DISABLE_DMABUF_RENDERER=1` devant la commande de lancement et [préviens-nous](https://github.com/marcus-universe/SoundNinja/issues).

Toutes les distros ne sont pas encore testées. Un souci ? [Ouvre une issue](https://github.com/marcus-universe/SoundNinja/issues).
