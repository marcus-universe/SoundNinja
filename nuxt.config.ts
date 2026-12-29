import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },

  css: ['./app/assets/css/main.css'],

  experimental: {
    appManifest: false,
  },

  vite: {
    plugins: [tailwindcss()],
  },

  modules: ['@nuxt/content', '@nuxt/fonts', '@nuxtjs/i18n', '@nuxt/icon'],

  content: {
    experimental: { sqliteConnector: 'native' },
    // The site is dark only: the default light code theme is unreadable on it.
    build: { markdown: { highlight: { theme: 'github-dark' } } },
  },

  fonts: {
    families: [
      {
        name: 'Nunito',
        provider: 'google',
        weights: [400, 600, 700, 800, 900],
      },
    ],
  },

  icon: {
    provider: 'none',
    clientBundle: {
      icons: [
        'ic:baseline-apple',
        'ri:windows-fill',
        'fa7-brands:linux',
        'fa7-brands:ubuntu',
        'fa7-brands:arch-linux',
        'fa7-brands:fedora',
        'fa7-brands:steam',
        'simple-icons:nixos',
        'ri:box-3-line',
        'ri:download-2-line',
        'ri:external-link-line',
        'ri:arrow-right-line',
        'ri:arrow-left-line',
        'ri:arrow-down-s-line',
        'ri:menu-line',
        'ri:terminal-box-line',
        'ri:file-copy-line',
        'ri:check-line',
        'ri:checkbox-circle-fill',
        'ri:remote-control-line',
        'ri:pause-fill',
        'ri:play-fill',
        'ri:smartphone-line',
        'ri:layout-grid-fill',
        'ri:sound-module-line',
        'ri:keyboard-box-line',
        'ri:code-s-slash-line',
      ],
    },
  },

  i18n: {
    defaultLocale: 'en',
    strategy: 'prefix_except_default',
    langDir: 'locales',
    locales: [
      { code: 'en', language: 'en-US', name: 'English', file: 'en.json' },
      { code: 'de', language: 'de-DE', name: 'Deutsch', file: 'de.json' },
      { code: 'fr', language: 'fr-FR', name: 'Français', file: 'fr.json' },
      { code: 'es', language: 'es-ES', name: 'Español', file: 'es.json' },
      { code: 'ja', language: 'ja-JP', name: '日本語', file: 'ja.json' },
      { code: 'zh', language: 'zh-CN', name: '中文', file: 'zh.json' },
    ],
    detectBrowserLanguage: false,
  },

  app: {
    pageTransition: { name: 'page', mode: 'out-in' },
    // Custom domain serves the project site at the domain root.
    // `/SoundNinja/` was the github.io project path and 404s here (HTML MIME on JS).
    baseURL: '/',
    head: {
      title: 'SoundNinja — Open Source Soundboard',
      meta: [
        { name: 'description', content: 'Modern, customizable, open source soundboard. Built with Tauri + Nuxt.' },
        { name: 'theme-color', content: '#222831' },
        { property: 'og:title', content: 'SoundNinja — Open Source Soundboard' },
        { property: 'og:description', content: 'Modern, customizable, open source soundboard.' },
        { property: 'og:type', content: 'website' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      ],
      htmlAttrs: { lang: 'en' },
    },
  },

  nitro: {
    prerender: {
      crawlLinks: true,
      routes: prerenderRoutes(),
    },
  },
})

function prerenderRoutes() {
  const localeCodes = ['en', 'de', 'fr', 'es', 'ja', 'zh']
  const pages = ['', '/download', '/impressum']
  const docsSlugs = [
    '',
    '/installation',
    '/windows',
    '/macos',
    '/linux-ubuntu',
    '/linux-arch',
    '/linux-fedora',
    '/linux-nixos',
    '/linux-steamos',
    '/adding-sounds',
    '/folder-projects',
    '/organizing-sounds',
    '/search',
    '/theme-editor',
    '/recording-editor',
    '/remote-control',
    '/midi',
    '/support',
  ]

  return localeCodes.flatMap((code) => {
    const prefix = code === 'en' ? '' : `/${code}`
    return [
      ...pages.map(page => `${prefix}${page || '/'}`),
      ...docsSlugs.map(slug => `${prefix}/docs${slug}`),
    ]
  })
}
