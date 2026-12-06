---
title: Ubuntu / Debian
description: SoundNinja unter Ubuntu, Debian und Ablegern mit dem .deb-Paket installieren.
order: 2.1
parent: installation
---

# Installation unter Ubuntu / Debian

SoundNinja gibt es als `.deb`-Paket für Ubuntu, Debian und darauf aufbauende Distros wie Linux Mint und Pop!_OS.

## Voraussetzungen

- Ubuntu 22.04 oder neuer, Debian 12 oder neuer. Die App braucht WebKitGTK 4.1, das ältere Versionen nicht mitbringen.
- PipeWire oder PulseAudio für den Ton
- CPU: x86_64 (`amd64`), ARM64 (`arm64`) oder ARMv7 (`armhf`). `uname -m` zeigt, welche du hast.

## Installieren

1. Die `.deb` für deine CPU von der [Download-Seite](/download?os=linux&distro=ubuntu) laden.
2. Mit `apt` installieren. Es holt `libwebkit2gtk-4.1-0` und `libgtk-3-0` gleich mit:

   ```bash
   cd ~/Downloads
   sudo apt install ./soundninja-linux-*.deb
   ```

3. **Sound Ninja** über das App-Menü starten oder `soundninja` im Terminal ausführen.

## Aktualisieren

Die neuere `.deb` laden und denselben `apt install`-Befehl ausführen. Er ersetzt die installierte Version und behält deine Einstellungen.

## Deinstallieren

```bash
sudo apt remove sound-ninja
```

Deine Einstellungen bleiben in `~/.local/share/com.soundninja.dev`. Für eine saubere Entfernung auch diesen Ordner löschen.

## Fehlerbehebung

- **`apt` findet `libwebkit2gtk-4.1-0` nicht:** deine Version ist zu alt. Auf Ubuntu 22.04 / Debian 12 oder neuer aktualisieren.
- **Kein Ton:** prüfen, ob PipeWire oder PulseAudio läuft, dann das Ausgabegerät in den SoundNinja-Einstellungen wählen.
- **Das Fenster bleibt weiß:** zuerst auf die neueste Version aktualisieren. Passiert es weiterhin, `WEBKIT_DISABLE_DMABUF_RENDERER=1` vor den Startbefehl setzen und [uns Bescheid geben](https://github.com/marcus-universe/SoundNinja/issues).

Noch ist nicht jede Distro getestet. Problem gefunden? [Issue öffnen](https://github.com/marcus-universe/SoundNinja/issues).
