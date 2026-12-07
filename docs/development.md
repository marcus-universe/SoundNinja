# Development setup

Clone, compile, and per-OS notes (including Windows ASIO / Steinberg SDK): [build-from-source.md](./build-from-source.md).

Requires [Node.js](https://nodejs.org/) 26 LTS and npm. Node 22 (22.22.3 or later) and Node 24 (24.15 or later) also work; Node 23 and 25 do not, because Nuxt and Vitest refuse them. Also needs the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for desktop builds (Rust stable, platform WebView).

Source: [github.com/marcus-universe/SoundNinja](https://github.com/marcus-universe/SoundNinja)

Install dependencies:

```bash
npm ci        # exact versions from package-lock.json
```

npm is the package manager of record: `package-lock.json` is the only lockfile, and CI installs with `npm ci`. Use `npm install <pkg>` when you add or upgrade a dependency so the lockfile stays in step. Running scripts through another runner (`bun run …`) works, but do not commit a second lockfile.

## Available dependencies

- [Nuxt 4](https://nuxt.com/) (Vue 3)
- [Tauri v2](https://tauri.app/)
- [Pinia](https://pinia.vuejs.org/)
- [SASS](https://sass-lang.com/)
- [@nuxtjs/i18n](https://i18n.nuxtjs.org/)
- [SortableJS](https://sortablejs.github.io/Sortable/)

## Compiles and hot-reloads for development

```bash
npm run tauri:serve
```

Stem separation (BS-RoFormer model) needs an extra build flag and a one-time model download. See [stems-model.md](./stems-model.md).

```bash
npm run tauri:serve:stems
```

## Compiles and minifies for production

```bash
npm run tauri:build
```

## Frontend only (no Tauri shell)

```bash
npm run dev
```

## Customize configuration

See [Nuxt Configuration](https://nuxt.com/docs/api/configuration/nuxt-config) and [Tauri Configuration](https://v2.tauri.app/reference/config/).
