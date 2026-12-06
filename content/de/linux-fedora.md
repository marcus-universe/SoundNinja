---
title: Fedora
description: SoundNinja unter Fedora mit dem AppImage nutzen.
order: 2.3
parent: installation
---

# Installation unter Fedora

Ein RPM gibt es noch nicht. Unter Fedora läuft SoundNinja als AppImage: eine Datei, keine Installation. Das klappt auf Workstation und auf Atomic-Desktops wie Silverblue und Kinoite.

## Voraussetzungen

- Eine aktuelle Fedora-Version
- PipeWire oder PulseAudio für den Ton
- CPU: x86_64 oder ARM64 (`aarch64`)

## Installieren

1. Das AppImage für deine CPU von der [Download-Seite](/download?os=linux&distro=fedora) laden.
2. Ausführbar machen und starten:

   ```bash
   cd ~/Downloads
   chmod +x soundninja-linux-*.AppImage
   ./soundninja-linux-*.AppImage
   ```

3. Die Datei an einen festen Ort verschieben, zum Beispiel `~/Applications`. Das AppImage ist die App.

## Ins App-Menü eintragen

Ein AppImage legt von sich aus keinen Starter an. [Gear Lever](https://flathub.org/apps/it.mijorus.gearlever) von Flathub erstellt einen und hält deine AppImages in einem Ordner.

## Aktualisieren

Das neuere AppImage laden und die alte Datei ersetzen.

## Deinstallieren

Das AppImage löschen. Deine Einstellungen bleiben in `~/.local/share/com.soundninja.dev`. Für eine saubere Entfernung auch diesen Ordner löschen.

## Fehlerbehebung

- **FUSE-Fehler beim Start:** `--appimage-extract-and-run` an den Befehl anhängen. Die App wird dann in einen temporären Ordner entpackt statt eingehängt.
- **Das Fenster bleibt weiß:** zuerst auf die neueste Version aktualisieren. Passiert es weiterhin, `WEBKIT_DISABLE_DMABUF_RENDERER=1` vor den Startbefehl setzen und [uns Bescheid geben](https://github.com/marcus-universe/SoundNinja/issues).

Um den FUSE-Fehler dauerhaft zu beheben, die FUSE-2-Bibliothek installieren:

```bash
sudo dnf install fuse-libs
```

Noch ist nicht jede Distro getestet. Problem gefunden? [Issue öffnen](https://github.com/marcus-universe/SoundNinja/issues).
