---
title: Sounds organisieren
description: Tags, Filter, Tabs, Gruppen, Sortierung, Mehrfachauswahl, Lautstärke und Hotkeys.
order: 4
---

# Sounds organisieren

SoundNinja ist für große Bibliotheken gebaut. **Tags und Filter**, Tabs, Suche, Mehrfachauswahl und Hotkeys — der Clip ist einen Klick (oder eine Taste) entfernt.

## Tabs

- Tab mit **Tab hinzufügen** anlegen. Farbe vergeben, damit die Leiste schnell scannbar bleibt.
- Die Ansicht **Alle** zeigt jeden Sound über alle Tabs.
- Ein Sound kann **einem oder mehreren Tabs** gehören. Rechtsklick → **Zu Tab verschieben**.

Tab-Übergänge: **Einstellungen → Darstellung → Oberfläche** — Slide, Fade, Buttons nacheinander oder Keine.

![Der Tab Memes mit den Gruppen Classics und Animals](/docs/tabs.webp)

## Gruppen

Eine Gruppe ist ein Rahmen mit Namen für Sounds, die zusammengehören.

- Rechtsklick auf leeren Board-Bereich: **Gruppe hinzufügen**. Rechtsklick auf ihren Namen: umbenennen, färben, entfernen.
- Zieh eine Gruppe an ihrem Namen, ihre Sounds kommen mit. Sounds lassen sich hinein- und herausziehen.
- Rahmenfarbe, Namensfarbe, Hintergrundfarbe und Button-Ausrichtung setzen, oder den Standard des Tabs nutzen.

### Nebeneinander

Zieh am rechten Rand einer Gruppe, um sie schmaler zu machen. Die anderen Gruppen füllen den Platz daneben ohne Lücken. Ein Doppelklick auf den Rand stellt wieder auf automatisch. Dasselbe gibt es per Rechtsklick unter **Breite**. In einem schmalen Fenster und am Handy stehen die Gruppen untereinander.

### Zuklappen

Klick auf den Namen einer Gruppe klappt sie zu, noch ein Klick klappt sie auf. Zugeklappt zeigt sie weiter, wie viele Sounds sie enthält und ob einer davon läuft. Zieh einen Sound darüber, und sie öffnet sich. **Alle Gruppen zuklappen** und **Alle Gruppen aufklappen** stehen im Rechtsklick-Menü. Das Projekt merkt sich, was zugeklappt ist.

## Tags

Tags gelten tabübergreifend. Ein Sound darf mehrere haben, und ihre Namen stehen auf den Buttons.

1. **Suchen** in der Sidebar öffnen. Die Filter erscheinen neben dem Board.
2. **Tags bearbeiten** drücken, dann Tags anlegen, umbenennen, umfärben oder löschen. **Fertig** schließt die Liste.
3. Rechtsklick auf einen Sound → **Tags** und die passenden anhaken.

![Der Tag-Editor neben dem Board](/docs/tags.webp)

Die Namen auf den Buttons lassen sich unter **Einstellungen → Darstellung → Buttons** ausblenden (**Tag-Badges anzeigen**).

Nach Tag und Dateityp filtern und das Board sortieren: [Suche und Filter](/docs/search).

## Neu anordnen

Drag-and-Drop in **Einstellungen → Steuerung → Verhalten** einschalten (**Umsortieren per Ziehen**). Dann Sounds und Gruppen ziehen. Neu anordnen gilt bei **Eigene Reihenfolge**.

### Buttons frei platzieren

Schalte **Buttons frei platzieren** in **Einstellungen → Steuerung → Verhalten** ein. Die Buttons bleiben dann dort, wo du sie ablegst, und jede Gruppe behält ihre eigene Anordnung.

- Beim Ziehen rastet ein Button an seinen Nachbarn ein. Mit gedrückter **Alt-Taste** nicht.
- Zieh am unteren Rand einer Gruppe, um ihre Höhe festzulegen. Ein Doppelklick stellt wieder auf automatisch.
- Rechtsklick auf leeren Board-Bereich → **Buttons wieder aufreihen** stellt sie zurück in Reihen.

Plätze und Höhen speichert das Projekt. Schaltest du die Einstellung aus, reihen sich die Buttons wie vorher auf; schaltest du sie ein, kehren sie an ihre Plätze zurück. Während einer Suche und in der Web-Steuerung stehen die Buttons in Reihen.

### Schmalere Buttons

Schalte **Buttonbreite an den Namen anpassen** in **Einstellungen → Darstellung → Buttons** ein. Buttons mit kurzem Namen werden schmaler, statt daneben Leerraum zu lassen.

## Mehrfachauswahl

Du musst vorher nichts einschalten. Taste halten und klicken:

- **Strg+Klick** (**Cmd+Klick** auf macOS) nimmt einen Sound dazu oder wieder heraus
- **Shift+Klick** wählt alles vom letzten Sound bis zu diesem
- Mit der Tastatur machen **Strg+Enter** und **Shift+Enter** dasselbe beim fokussierten Sound
- Klick auf leeres Board leert die Auswahl. Die Mehrfachauswahl endet dann von selbst

Der Button **Mehrfachauswahl** in der Navbar geht weiterhin. Dann bleibt sie an, bis du **Fertig** drückst, ein normaler Klick wählt einen Sound an oder ab, und du kannst auf leerem Board einen **Rahmen** ziehen.

### Mehrere auf einmal ändern

**Rechtsklick auf einen der ausgewählten Sounds.** Das Menü zeigt, wie viele ausgewählt sind, und was du wählst, gilt für alle: Lautstärke, Loop, Tabs, Tags, Gruppe, Farben, Hintergrundbild und Entfernen. Ein Strich statt eines Hakens heißt: Nur manche haben diesen Tab oder Tag.

**Umbenennen** öffnet ein Fenster für alle:

- **Einzeln**: ein Feld pro Sound, **Enter** springt zum nächsten
- **Nummeriert**: ein Name, in Board-Reihenfolge hochgezählt, zum Beispiel „Trommel 1“, „Trommel 2“, „Trommel 3“

Jede Änderung ist ein einziger Schritt beim Rückgängigmachen. Rechtsklick auf einen Sound außerhalb der Auswahl ändert nur diesen.

Die Sammelleiste zeigt die Anzahl plus **Farbe**, **In Tab verschieben…**, **In Gruppe verschieben…**, **Löschen** und **Fertig**.

In der Mehrfachauswahl zeigt jeder Button einen **8-Zeichen-ID-Chip**. Rechtsklick auf den Chip kopiert die ID, solange der Sound nicht einer von mehreren ausgewählten ist.

## Lautstärke pro Sound

Rechtsklick → **Lautstärke**. Slider von 0 % bis 100 %. **Doppelklick** setzt auf 100 % zurück.

Das stapelt sich mit der Master-Ausgangslautstärke in den Einstellungen.

## Hotkeys und Sound-IDs

Jeder Sound hat eine 8-stellige ID. Kopieren über das Button-Kontextmenü (**ID kopieren**) oder den Mehrfachauswahl-Chip.

**Einstellungen → Steuerung → Sound-Trigger**: Taste an eine Sound-ID binden. Globale Hotkeys sind optional. **Hotkey zuweisen** im Kontextmenü springt dorthin, ID vorausgefüllt.

Dieselbe ID nutzt [Bitfocus Companion](/docs/remote-control) zum Auslösen.

## Hintergrundbilder und Farben

Rechtsklick auf einen Sound: eigene Farben oder ein Hintergrundbild. Das ist getrennt vom [Theme Creator](/docs/theme-editor), der das ganze Board gestaltet.

Der Picker ist ein Dialog **Hintergrundbild** (PNG, JPEG, GIF, WebP):

- **Lokale Dateien** — Ordner hinzufügen, einzelne Datei wählen, Dateinamen suchen, Rastervorschau, Ordner aus der Bibliothek entfernen
- **GifSnap** — GIFs online suchen, ohne API-Key. Beim ersten Besuch musst du GifSnap-Anfragen akzeptieren; Suchergebnisse werden gecacht, um Traffic zu sparen. Siehe [GifSnap](https://gifsnap.com).
- **KLIPY** — GIFs online suchen. Eigenen API-Key unter **Einstellungen → Allgemein → Integrationen**. Der Key landet nicht in Projektdateien.

Nach der Wahl Bild auf dem Button schieben und zuschneiden.

## Doppelte Sounds entfernen

Dieselbe Datei auf zwei Buttons belegt den Platz doppelt. **Datei → Doppelte Sounds suchen** vergleicht den Inhalt aller Sounddateien, nicht ihre Namen.

1. Für jede Gruppe gleicher Dateien den Button wählen, der bleibt.
2. **Zusammenführen** drücken. Der Button steht jetzt in allen Tabs und Gruppen der anderen und übernimmt ihre Tags und Tastenkürzel.

In einem [Ordner-Projekt](/docs/folder-projects) wandern die überzähligen Dateien in den Ordner `.trash`, an ihre Stelle treten Links. In anderen Projekten bleiben deine Dateien, wie sie sind. **Rückgängig** holt alles zurück.

![Der Dialog zeigt zwei Paare gleicher Dateien und markiert den Button, der bleibt](/docs/duplicates.webp)
