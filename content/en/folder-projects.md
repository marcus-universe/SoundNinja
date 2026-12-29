---
title: Folder projects
description: "A board that is a plain folder: tabs are folders, sounds are files."
order: 3.5
---

# Folder projects

A folder project keeps everything in one folder. What you change in the app changes in the folder, and the other way round.

![The project folder on the left, the board made from it on the right](/docs/folder-project.webp)

## What is where

- `project.sninja` — the project file
- `sounds` — every folder in it is a tab, every folder inside a tab is a group
- `gifs` — the images of the buttons
- `.trash` — what you deleted in the app

Copy an audio file into a tab's folder, and its button appears. Rename a tab, and its folder is renamed.

## Create one

**File → New Project** asks for a folder and sets it up.

## Projects from older versions

Every project has a folder of its own now. When you open a project from an older version, the app asks once:

1. Choose the name and place of the folder.
2. **Copy** the sounds into it, or **Link** them where they are. The dialog says how much room a copy takes.
3. Press **Create folder**.

The old project file and your original sounds stay as they are. Open the old file again, and the app offers the folder you already have.

![The dialog asks for the name of the folder and whether to copy or link the sounds](/docs/convert.webp)

**File → Save As** makes a folder too, with all sounds and images in it. **Edit → Open Project Folder** shows the folder of the project that is open.

## Links

A sound that belongs to several tabs exists only once. The other tabs hold a small `.snlink` file that points to it. Folders and sounds from elsewhere, for instance on another disk, can be linked the same way when you import them.

## Move, back up, share

Copy the whole folder. The copy works on its own, on another computer too. Sounds linked from outside the folder are not part of it.
