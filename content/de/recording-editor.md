---
title: Aufnahme-Editor
description: Mikrofon oder PC-Audio aufnehmen, den Clip bearbeiten und aufs Board legen.
order: 6
---

# Aufnahme-Editor

Nimm einen Clip in SoundNinja auf, schneide ihn zu und importiere ihn in einen Tab oder speichere ihn als Datei. Öffnen über **Aufnahme** in der Player-Leiste.

![Eine Aufnahme im Aufnahme-Editor mit Auswahl und zwei vorgemerkten Clips](/docs/record-editor.webp)

## Eingang wählen

Unter **Einstellungen → Audio**:

- **Eingabegeräte** — Mikrofon
- **Ausgabegeräte (PC-Audio)** — Loopback dessen, was der PC spielt
- **Eingangslautstärke** — Aufnahme-Gain von 0 % bis 200 %

Der Aufnahme-Button nutzt das hier gewählte Gerät.

## Take bearbeiten

- Ziehen über die Wellenform wählt aus, Klicken setzt die Abspielposition, Scrollen zoomt. Darunter siehst du die ganze Aufnahme in klein.
- **Vollbild** (F) zeigt nur die Wellenform und ihre Werkzeuge.
- Tasten: Leertaste spielt ab, I und O setzen Anfang und Ende der Auswahl, die Pfeiltasten bewegen die Abspielposition.
- Auf die Auswahl zuschneiden oder sie löschen, normalisieren, Rauschen mindern.
- Rückgängig und Wiederholen über mehrere Schritte.

## Speichern oder importieren

1. Die ganze Aufnahme oder eine Auswahl zur Clip-Liste hinzufügen und jedem Clip einen Namen geben.
2. Unter der Liste Tab und Gruppe wählen. **Neuer Tab…** und **Neue Gruppe…** legen sie gleich mit an.
3. **Importieren** drücken.

**Als Datei speichern…** schreibt Aufnahme, Auswahl oder Clip stattdessen in eine WAV-Datei. Aufs Board kommt dabei nichts.

## Stem-Trennung (optional)

Offizielle Windows-, macOS- und Linux-Release-Builds enthalten das **Stems**-Feature. Der Aufnahme-Editor kann **Gesang** oder **Musik** behalten. Dafür gibt es zwei Modelle, zwischen denen du im Menü **Stems** und in den Einstellungen wechselst:

| Modell | Gut für | Größe |
| --- | --- | --- |
| **BS-RoFormer** | Beste Qualität. Dauert länger, braucht 3 bis 9 GB freien Arbeitsspeicher. | 166 MB |
| **Demucs v4** | Viel schneller, auch auf schwachen Computern. Nur für nicht kommerzielle Nutzung (CC BY-NC). | 169 MB |

Öffne **Stems** und wähle, was bleiben soll. Ein Balken zeigt den Fortschritt und die ungefähre Restzeit, **Abbrechen** hält an. Kurze Clips dauern Sekunden.

![Das Menü „Stems“ mit „Stimme behalten“, „Musik behalten“ und der Modellauswahl](/docs/stems-menu.webp)

Die Modelle sind **nicht** Teil von Sound Ninja. Lade sie unter **Einstellungen → Leistung & Speicher → Stem-Trennung**, über den Erststart-Hinweis oder hake sie im Windows-Installer an.

![Die beiden Stem-Modelle und was rechnet, in den Einstellungen](/docs/stems-settings.webp)

Dort stellst du auch ein, was rechnet: **Automatisch** probiert bei der ersten Trennung deine Grafikkarte aus und nutzt sie, wenn sie richtig rechnet und schneller ist als der Prozessor. Auch die Zahl der Prozessor-Threads lässt sich festlegen. Macs mit Intel-Prozessor rechnen immer auf dem Prozessor.

Eigene Source-Builds brauchen extra Flags (`tauri:serve:stems` / `tauri:build:stems`).
