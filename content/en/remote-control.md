---
title: Remote Control
description: "Trigger SoundNinja from a phone, Bitfocus Companion or your own script over the local network."
order: 7
---

# Remote Control

SoundNinja can listen on your local network so Bitfocus Companion (or any HTTP/WebSocket client) can play and stop sounds.

## Enable the remote server

1. Open **Settings → Remote**.
2. Enable the remote server. Default port is **7331**.
3. Optional: set a token. Clients must send it as a Bearer token or `?token=`.
4. Copy the `http://IP:PORT` URL, or copy the system IP from **Settings → About**.

Windows may show a firewall prompt the first time the server starts. Allow private-network access.

![The remote settings with port, token and address](/docs/remote.webp)

## Phone or tablet

The web control shows your board in a browser on the same network. There is nothing to install.

1. Open **Settings → Remote** and turn on **Enable web control**.
2. Scan the QR code, or open the link on the other device.

Anyone on the network with the link can control the soundboard. A new access code locks out old links.

## Bitfocus Companion

1. Install [Bitfocus Companion](https://bitfocus.io/companion).
2. Download the Companion module from the [Download page](/download#companion). It is versioned apart from the app, and there is no Companion Store package yet.
3. In Companion: **Modules → Load module package** and pick the `.tgz`.
4. Add a **Sound Ninja** connection. Paste the PC IP, port, and token if you set one.

## Buttons

The presets list all sounds by tab and group. Drag one onto a page. The button shows the name of the sound, takes its color and turns green while it plays.

Rename, recolor, add or remove sounds in SoundNinja, and Companion follows by itself. There is no need to turn the connection off and on. This needs module version 1.1.0; colors and groups also need SoundNinja 0.9.0.

Buttons from module version 1.0.0 have a fixed text. Drag their preset onto the page once more, or enter the variable of the sound as text.

## Actions

- **Trigger Sound** — pick from the live dropdown, or type an 8-character sound ID (Companion variables work)
- **Stop Sound** — stop one playing sound by ID
- **Stop All** — stop every playing sound

Copy a sound ID in SoundNinja from the button context menu or the multi-select ID chip.

## Feedbacks and variables

- **Sound Playing** — true while that sound ID is active (use it for button color)
- **Sound Colors** — the button takes the color the sound has in SoundNinja
- `$(soundninja:connected)` — `true` / `false`
- `$(soundninja:playing_count)` — how many sounds are playing
- `$(soundninja:last_triggered)` — last triggered sound ID
- `$(soundninja:sound_ID)` — name of the sound with that ID, for example `$(soundninja:sound_a1b2c3d4)`

## HTTP API (advanced)

Base path: `/api/v1`

- `GET /info` — app name, version, protocol, whether a token is required
- `GET /sounds` — sound list (id, name, tabs, active, color)
- `GET /state` — sounds, currently playing IDs, and the tabs with their groups
- `POST /trigger` with `{ "id" }` — play a sound
- `GET /trigger/:id` — play (easy to test in a browser)
- `POST /stop` with optional `{ "id" }` — stop one sound or all
- `GET /ws` — live state; send trigger/stop commands inbound
