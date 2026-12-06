---
title: SteamOS
description: SoundNinja auf einem Steam Deck oder anderen SteamOS-Gerät mit dem AppImage nutzen.
order: 2.5
parent: installation
---

# Installation unter SteamOS

SteamOS hält die Systempartition schreibgeschützt, und Systemupdates entfernen mit `pacman` installierte Pakete. Nimm das AppImage: Es liegt in deinem Home-Ordner und übersteht Updates.

## Voraussetzungen

- Steam Deck (x86_64) oder ein ARM-Gerät wie Steam Frame (ARM64)
- Desktop-Modus für die Installation

## Installieren

1. Power-Taste gedrückt halten und **Zum Desktop wechseln** wählen.
2. Das AppImage von der [Download-Seite](/download?os=linux&distro=steamos) laden: x86_64 für Steam Deck, ARM64 für Steam Frame.
3. Ausführbar machen. In Dolphin: Rechtsklick auf die Datei, dann **Eigenschaften → Berechtigungen → Ausführbar**. Oder in Konsole:

   ```bash
   chmod +x ~/Downloads/soundninja-linux-*.AppImage
   ```

4. Die Datei doppelklicken, um SoundNinja zu starten.

## Im Gaming-Modus nutzen

Das AppImage vorher in einen festen Ordner wie `~/Applications` verschieben. Steam speichert den Pfad.

1. Im Desktop-Modus Steam öffnen und **Spiele → Steam-fremdes Spiel meiner Bibliothek hinzufügen** wählen.
2. Auf **Durchsuchen** klicken, das AppImage wählen und bestätigen.
3. Zurück im Gaming-Modus liegt SoundNinja unter **Bibliothek → Steam-fremd**.

## Aktualisieren

Das neuere AppImage laden und die alte Datei ersetzen. Den Dateinamen beibehalten, damit die Steam-Verknüpfung weiter funktioniert.

## Deinstallieren

Das AppImage löschen und die Verknüpfung aus der Steam-Bibliothek entfernen. Deine Einstellungen bleiben in `~/.local/share/com.soundninja.dev`. Für eine saubere Entfernung auch diesen Ordner löschen.

## Fehlerbehebung

- **FUSE-Fehler beim Start:** `--appimage-extract-and-run` an den Befehl anhängen. Die App wird dann in einen temporären Ordner entpackt statt eingehängt.
- **Das Fenster bleibt weiß:** zuerst auf die neueste Version aktualisieren. Passiert es weiterhin, `WEBKIT_DISABLE_DMABUF_RENDERER=1` vor den Startbefehl setzen und [uns Bescheid geben](https://github.com/marcus-universe/SoundNinja/issues).

Noch ist nicht jede Distro getestet. Problem gefunden? [Issue öffnen](https://github.com/marcus-universe/SoundNinja/issues).
