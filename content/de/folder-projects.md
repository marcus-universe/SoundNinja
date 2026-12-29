---
title: Ordner-Projekte
description: "Ein Board als gewöhnlicher Ordner: Tabs sind Ordner, Sounds sind Dateien."
order: 3.5
---

# Ordner-Projekte

Ein Ordner-Projekt hält alles in einem Ordner. Was du in der App änderst, ändert sich im Ordner, und umgekehrt.

![Links der Projektordner, rechts das Board daraus](/docs/folder-project.webp)

## Was wo liegt

- `project.sninja` — die Projektdatei
- `sounds` — jeder Ordner darin ist ein Tab, jeder Ordner in einem Tab eine Gruppe
- `gifs` — die Bilder der Buttons
- `.trash` — was du in der App gelöscht hast

Kopiere eine Audiodatei in den Ordner eines Tabs, und ihr Button erscheint. Benenne einen Tab um, und sein Ordner heißt genauso.

## Anlegen

**Datei → Neues Projekt** fragt nach einem Ordner und richtet ihn ein.

## Projekte aus älteren Versionen

Jedes Projekt hat jetzt einen eigenen Ordner. Öffnest du ein Projekt aus einer älteren Version, fragt die App einmal:

1. Name und Ort des Ordners wählen.
2. Sounds hinein **kopieren** oder dort **verlinken**, wo sie liegen. Der Dialog zeigt, wie viel Platz eine Kopie braucht.
3. **Ordner anlegen** drücken.

Die alte Projektdatei und deine Original-Sounds bleiben, wie sie sind. Öffnest du die alte Datei noch einmal, bietet die App den vorhandenen Ordner an.

![Der Dialog fragt nach dem Namen des Ordners und ob die Sounds kopiert oder verlinkt werden](/docs/convert.webp)

**Datei → Speichern unter** legt ebenfalls einen Ordner an, mit allen Sounds und Bildern. **Bearbeiten → Projektordner öffnen** zeigt den Ordner des geöffneten Projekts.

## Links

Ein Sound, der zu mehreren Tabs gehört, liegt nur einmal da. In den anderen Tabs steht eine kleine `.snlink`-Datei, die auf ihn zeigt. Ordner und Sounds von anderswo, etwa von einer anderen Festplatte, lassen sich beim Import genauso verlinken.

## Umziehen, sichern, teilen

Kopiere den ganzen Ordner. Die Kopie ist eigenständig, auch auf einem anderen Computer. Sounds, die von außerhalb verlinkt sind, gehören nicht dazu.
