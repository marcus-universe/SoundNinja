# Remote control / Companion

Sound Ninja can expose a local HTTP + WebSocket API so [Bitfocus Companion](https://bitfocus.io/companion) (or any HTTP client) can trigger sounds by ID and stop playback.

1. Open **Settings → Remote** and enable the server (default port `7331`).
2. Copy the `http://IP:PORT` URL from that tab, or copy the system IP from **Settings → About**.
3. Download the latest [Companion module `.tgz`](https://github.com/marcus-universe/companion-module-soundninja/releases/latest) and load it in Companion (**Modules → Load module package**). Paste the IP + port into the connection.

Source: [companion-module-soundninja](https://github.com/marcus-universe/companion-module-soundninja). Run **Actions → Release** in that repo to create a GitHub Release **draft** and attach `SoundNinja-Companion.tgz` plus `SoundNinja-Companion-{Version}.tgz`.

Optional token: set one in Remote settings. Clients send `Authorization: Bearer <token>` or `?token=`.

API (`/api/v1`):

| Method | Path | Auth | Description |
| ------ | ---- | ---- | ----------- |
| GET | `/info` | no | App name, version, protocol, whether a token is required |
| GET | `/sounds` | yes | Sound list (`id`, `name`, `tabs`, `active`, `color`) |
| GET | `/state` | yes | Sounds, currently playing IDs, tabs with their groups |
| POST | `/trigger` `{ "id" }` | yes | Play a sound |
| GET | `/trigger/:id` | yes | Play a sound (browser-testable) |
| POST | `/stop` `{ "id"? }` | yes | Stop one sound, or all if `id` omitted |
| GET | `/ws` | yes | Live state push; inbound `{ "cmd": "trigger"\|"stop", "id"? }` |

Every WebSocket client gets the whole state when it connects and again after each change: a sound starts, stops, is added, removed, renamed, recoloured or moved, or a tab or group changes.

```json
{
  "type": "state",
  "sounds": [
    { "id": "a1b2c3d4", "name": "Air horn", "tabs": ["Show"], "active": false, "color": { "bg": "#ff8800" } }
  ],
  "playing": [],
  "tabs": [
    {
      "name": "Show",
      "color": { "border": "#29d4ff" },
      "sounds": [],
      "groups": [{ "name": "Intro", "sounds": ["a1b2c3d4"] }]
    }
  ]
}
```

- `color` holds only what the user set, as `#rrggbb`: `bg`, `text`, `border`. Without colours of its own, the field is missing.
- `tabs` are in the order of the tab bar, starting with `All`, which holds every sound. `tabs[].sounds` are the IDs outside of any group, `tabs[].groups[].sounds` the IDs in a group, both in board order.
- `color` and `tabs` exist since Sound Ninja 0.9.0. Protocol version stays `1`: fields are only added, so ignore what you do not know.

Windows may prompt to allow Sound Ninja through the firewall the first time the server starts.
