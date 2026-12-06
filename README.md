# SoundNinja Landing Page

Static marketing site for [SoundNinja](https://github.com/marcus-universe/SoundNinja) — modern, customizable, open source soundboard.

**Live:** https://soundninja.marcus-universe.com/

## Stack

- [Nuxt 4](https://nuxt.com/) (static generate)
- [Tailwind CSS v4](https://tailwindcss.com/)
- [@nuxtjs/i18n](https://i18n.nuxtjs.org/) (English + German)
- [@nuxt/fonts](https://fonts.nuxt.com/) (Nunito)

## Develop

```bash
npm install
npm run dev
```

## Build & deploy

```bash
npm run generate   # → .output/public
npm run preview    # serve static output
```

Push to `landing-page` triggers GitHub Actions, which builds and deploys to GitHub Pages directly.

### One-time GitHub Pages setup

1. Repo **Settings → Pages**
2. Source: **GitHub Actions**
3. Custom domain: `soundninja.marcus-universe.com`
4. **Settings → Environments → github-pages → Deployment branches**: allow `landing-page`

`app.baseURL` is `/`. The custom domain serves this project site at the domain root.

## Structure

| Path | Purpose |
|------|---------|
| `app/pages/index.vue` | Hero + features slideshow |
| `app/pages/impressum.vue` | Legal notice (placeholder) |
| `i18n/locales/` | EN / DE copy |
| `public/screenshots/` | Feature image placeholders |

## License

Landing page code in this branch follows the same project. SoundNinja app is [GPL-3.0](https://github.com/marcus-universe/SoundNinja/blob/main/LICENSE).
