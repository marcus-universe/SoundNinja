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

## Vorhandenes Projekt umwandeln

1. Projekt öffnen und **Datei → In Ordner-Projekt umwandeln** wählen.
2. Sounds ins Projekt kopieren oder verlinken. Deine Originaldateien werden in keinem Fall verschoben.
3. Ordner wählen. Ist es nicht der Ordner des Projekts selbst, entsteht eine Kopie, und das alte Projekt bleibt, wie es ist.

![Der Dialog fragt, ob die Sounds kopiert oder verlinkt werden](/docs/convert.webp)

## Links

Ein Sound, der zu mehreren Tabs gehört, liegt nur einmal da. In den anderen Tabs steht eine kleine `.snlink`-Datei, die auf ihn zeigt. Ordner und Sounds von anderswo, etwa von einer anderen Festplatte, lassen sich beim Import genauso verlinken.

## Umziehen, sichern, teilen

Kopiere den ganzen Ordner. Die Kopie ist eigenständig, auch auf einem anderen Computer. Sounds, die von außerhalb verlinkt sind, gehören nicht dazu.
