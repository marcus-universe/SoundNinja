---
title: Arch Linux
description: SoundNinja unter Arch Linux und Ablegern mit dem fertigen pacman-Paket installieren.
order: 2.2
parent: installation
---

# Installation unter Arch Linux

Fertige `soundninja-bin`-Pakete für `x86_64` und `aarch64` liegen jedem GitHub-Release bei. Auf aur.archlinux.org sind sie noch nicht, `yay -S soundninja-bin` findet sie also nicht.

## Voraussetzungen

- Arch Linux oder ein Ableger wie Manjaro oder EndeavourOS
- PipeWire oder PulseAudio für den Ton
- `pacman` installiert die Abhängigkeiten mit: `webkit2gtk-4.1`, `gtk3`, `libayatana-appindicator`, `alsa-lib`, `libpipewire`, `libpulse`

## Installieren

1. Das Paket für deine CPU von der [Download-Seite](/download?os=linux&distro=arch) laden.
2. Mit `pacman` installieren:

   ```bash
   cd ~/Downloads
   sudo pacman -U ./soundninja-bin-*.pkg.tar.*
   ```

3. **Sound Ninja** über das App-Menü starten oder `soundninja` im Terminal ausführen.

## Direkt im Terminal installieren

Das holt das neueste Paket für deine CPU und installiert es in einem Rutsch:

```bash
arch=$(uname -m)   # x86_64 or aarch64
url=$(curl -fsSL https://api.github.com/repos/marcus-universe/SoundNinja/releases/latest \
  | grep -oE 'https://[^"]+/soundninja-bin-[^"]+-'"${arch}"'\.pkg\.tar\.(zst|xz)' | head -n1)
curl -fLO "$url"
sudo pacman -U ./soundninja-bin-*-"${arch}".pkg.tar.*
```

## Mit makepkg bauen

Jedes Release enthält auch den AUR-Quell-Tarball `soundninja-aur-<version>.tar.gz` mit dem `PKGBUILD`. Von der Release-Seite laden, dann:

```bash
mkdir -p soundninja-bin && tar xf soundninja-aur-*.tar.gz -C soundninja-bin
cd soundninja-bin && makepkg -si
```

## Aktualisieren

Das neuere Paket genauso installieren. `pacman -U` aktualisiert an Ort und Stelle und behält deine Einstellungen.

## Deinstallieren

```bash
sudo pacman -R soundninja-bin
```

Deine Einstellungen bleiben in `~/.local/share/com.soundninja.dev`. Für eine saubere Entfernung auch diesen Ordner löschen.

## Fehlerbehebung

- **Das Fenster bleibt weiß:** zuerst auf die neueste Version aktualisieren. Passiert es weiterhin, `WEBKIT_DISABLE_DMABUF_RENDERER=1` vor den Startbefehl setzen und [uns Bescheid geben](https://github.com/marcus-universe/SoundNinja/issues).

Noch ist nicht jede Distro getestet. Problem gefunden? [Issue öffnen](https://github.com/marcus-universe/SoundNinja/issues).
