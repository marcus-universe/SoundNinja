---
title: Fernsteuerung
description: "SoundNinja per Handy, Bitfocus Companion oder eigenem Skript über das lokale Netz auslösen."
order: 7
---

# Fernsteuerung

SoundNinja kann im lokalen Netz lauschen, damit Bitfocus Companion (oder jeder HTTP/WebSocket-Client) Sounds spielt und stoppt.

## Remote-Server einschalten

1. **Einstellungen → Fernsteuerung** öffnen.
2. Remote-Server aktivieren. Standardport ist **7331**.
3. Optional: Token setzen. Clients senden ihn als Bearer-Token oder `?token=`.
4. `http://IP:PORT` kopieren oder die System-IP unter **Einstellungen → Info** holen.

Windows kann beim ersten Start eine Firewall-Abfrage zeigen. Zugriff im privaten Netz erlauben.

![Die Einstellungen der Fernsteuerung mit Port, Token und Adresse](/docs/remote.webp)

## Handy oder Tablet

Die Web-Steuerung zeigt dein Board im Browser eines Geräts im selben Netz. Installieren musst du nichts.

1. **Einstellungen → Fernsteuerung** öffnen und **Web-Steuerung aktivieren** einschalten.
2. QR-Code scannen oder den Link auf dem anderen Gerät öffnen.

Wer im Netz den Link hat, kann das Soundboard steuern. Ein neuer Zugangscode sperrt alte Links aus.

## Bitfocus Companion

1. [Bitfocus Companion](https://bitfocus.io/companion) installieren.
2. Das Companion-Modul von der [Download-Seite](/download#companion) laden. Es hat eine eigene Version, getrennt von der App, und es gibt noch kein Companion-Store-Paket.
3. In Companion: **Modules → Load module package** und die `.tgz` wählen.
4. Eine **Sound Ninja**-Verbindung anlegen. PC-IP, Port und Token eintragen.

## Buttons

Die Presets listen alle Sounds nach Tab und Gruppe. Zieh eins auf eine Seite. Der Button zeigt den Namen des Sounds, übernimmt seine Farbe und wird grün, solange er läuft.

Benennst du in SoundNinja Sounds um, färbst sie, fügst welche hinzu oder löschst welche, zieht Companion von selbst nach. Die Verbindung muss nicht mehr aus- und eingeschaltet werden. Das braucht Modul-Version 1.1.0, Farben und Gruppen zusätzlich SoundNinja 0.9.0.

Buttons aus Modul-Version 1.0.0 haben festen Text. Zieh ihr Preset noch einmal auf die Seite, oder trag die Variable des Sounds als Text ein.

## Aktionen

- **Trigger Sound** — aus dem Live-Dropdown wählen oder 8-stellige Sound-ID tippen (Companion-Variablen gehen)
- **Stop Sound** — einen spielenden Sound per ID stoppen
- **Stop All** — alle spielenden Sounds stoppen

Sound-ID in SoundNinja über das Button-Kontextmenü oder den Mehrfachauswahl-Chip kopieren.

## Feedbacks und Variablen

- **Sound Playing** — wahr, solange diese Sound-ID aktiv ist (für Button-Farbe)
- **Sound Colors** — der Button übernimmt die Farbe, die der Sound in SoundNinja hat
- `$(soundninja:connected)` — `true` / `false`
- `$(soundninja:playing_count)` — wie viele Sounds spielen
- `$(soundninja:last_triggered)` — zuletzt ausgelöste Sound-ID
- `$(soundninja:sound_ID)` — Name des Sounds mit dieser ID, zum Beispiel `$(soundninja:sound_a1b2c3d4)`

## HTTP-API (fortgeschritten)

Basispfad: `/api/v1`

- `GET /info` — App-Name, Version, Protokoll, ob ein Token nötig ist
- `GET /sounds` — Soundliste (id, name, tabs, active, color)
- `GET /state` — Sounds, gerade spielende IDs und die Tabs mit ihren Gruppen
- `POST /trigger` mit `{ "id" }` — Sound abspielen
- `GET /trigger/:id` — abspielen (einfach im Browser testen)
- `POST /stop` mit optionalem `{ "id" }` — einen Sound oder alle stoppen
- `GET /ws` — Live-Status; Trigger/Stop eingehend senden
