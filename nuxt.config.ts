// https://nuxt.com/docs/api/configuration/nuxt-config
import type { EventEmitter } from 'node:events'
import { defineNuxtConfig } from 'nuxt/config'

/** Tauri WebView + leftover HMR clients drop sockets. Nuxt 4 treats that as fatal. */
function isTransientSocketError(reason: unknown): boolean {
  const err = reason as { code?: string; message?: string } | undefined
  const msg = String(err?.message || reason || '')
  return err?.code === 'ECONNRESET' || err?.code === 'EPIPE' || msg.includes('ECONNRESET') || msg.includes('EPIPE')
}

// nuxi fork: process.once('unhandledRejection') → IPC restart. Socket drops from
// WebView2 must not kill the child. Swallow before nuxi's listener runs.
const rawEmit = process.emit.bind(process) as (event: string | symbol, ...args: unknown[]) => boolean
;(process as NodeJS.Process).emit = ((event: string | symbol, ...args: unknown[]) => {
  if (
    (event === 'unhandledRejection' || event === 'uncaughtException')
    && isTransientSocketError(args[0])
  ) {
    // true = Node marks it handled (false → triggerUncaughtException on Node 23)
    return true
  }
  return rawEmit(event, ...args)
}) as typeof process.emit

function swallowSockErr(err: unknown) {
  if (isTransientSocketError(err)) return
}

function hardenHttpServer(server: (EventEmitter & { __snHardened?: boolean }) | null | undefined) {
  if (!server || server.__snHardened) return
  server.__snHardened = true
  server.on('connection', (socket: EventEmitter) => {
    socket.on('error', swallowSockErr)
  })
  server.on('error', (err: unknown) => {
    if (isTransientSocketError(err)) return
    console.error('[http]', err)
  })
  server.on('clientError', (err: unknown, socket: { writable?: boolean; end: (s: string) => void }) => {
    if (isTransientSocketError(err) || !socket.writable) return
    try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n') } catch { /* closed */ }
  })
}

export default defineNuxtConfig({
  compatibilityDate: '2024-11-01',
  srcDir: 'src/',
  ssr: false,

  // HTML elements newer than Vue's list of native tags, which it would
  // otherwise try to resolve as components.
  vue: {
    compilerOptions: {
      isCustomElement: (tag) => tag === 'search',
    },
  },

  typescript: {
    tsConfig: {
      compilerOptions: {
        target: 'ESNext',
        moduleResolution: 'bundler',
        ignoreDeprecations: '6.0',
      },
    },
  },

  // Pin IPv4 so Tauri WebView2 does not hit ::1 / localhost and reset the socket.
  devServer: {
    host: '127.0.0.1',
    port: 3000,
  },

  nitro: {
    preset: 'static',
    output: {
      publicDir: 'dist',
    },
  },

  hooks: {
    listen(server) {
      hardenHttpServer(server)
    },
    'vite:extendConfig'(config) {
      const server = (config.server || {}) as Record<string, unknown>
      server.host = '127.0.0.1'
      server.port = 3000
      server.strictPort = true
      // No hmr.port — Vite would open a second WS bind on 3000 and collide with HTTP.
      server.hmr = { protocol: 'ws', host: '127.0.0.1' }
      Object.assign(config, { server })
    },
    'vite:serverCreated'(viteServer) {
      hardenHttpServer(viteServer.httpServer)
      viteServer.ws?.on?.('connection', (socket: EventEmitter) => {
        socket.on('error', swallowSockErr)
      })
    },
  },

  modules: ['@pinia/nuxt', '@nuxtjs/i18n', '@nuxt/eslint', '@ui-sdk/vue'],

  i18n: {
    strategy: 'no_prefix',
    defaultLocale: 'en',
    // @nuxtjs/i18n v10 always code-splits file-based locales, so each of the six
    // JSON files is its own chunk and only the active one is fetched.
    locales: [
      { code: 'en', name: 'English', file: 'en.json' },
      { code: 'de', name: 'Deutsch', file: 'de.json' },
      { code: 'es', name: 'Español', file: 'es.json' },
      { code: 'fr', name: 'Français', file: 'fr.json' },
      { code: 'ja', name: '日本語', file: 'ja.json' },
      { code: 'zh-Hans', name: '简体中文', file: 'zh-Hans.json' },
    ],
    langDir: 'locales/',
    detectBrowserLanguage: false,
  },

  components: {
    dirs: [
      {
        path: '~/components',
        pathPrefix: false,
      },
    ],
  },

  css: [
    '@ui-sdk/core/web.css',
    '~/assets/scss/main.scss',
  ],

  // Nuxt 4.4.x plugins often transform without emitting maps; keep them off for Tauri builds.
  sourcemap: {
    client: false,
    server: false,
  },

  vite: {
    clearScreen: false,
    server: {
      strictPort: true,
    },
    envPrefix: ['VITE_', 'TAURI_'],
    optimizeDeps: {
      // Pre-bundle Tauri + Sortable so first load does not restart the esbuild service.
      include: [
        '@tauri-apps/api/app',
        '@tauri-apps/api/core',
        '@tauri-apps/api/event',
        '@tauri-apps/api/webviewWindow',
        '@tauri-apps/api/window',
        '@tauri-apps/plugin-dialog',
        '@tauri-apps/plugin-fs',
        '@tauri-apps/plugin-opener',
        '@tauri-apps/plugin-os',
        '@tauri-apps/plugin-process',
        '@tauri-apps/plugin-sql',
        '@tauri-apps/plugin-updater',
        'sortablejs',
      ],
    },
    build: {
      sourcemap: false,
      // Only ever runs inside an up-to-date WebView2/WebKit, so no downlevel
      // transpilation and no polyfills.
      target: 'esnext',
      cssCodeSplit: true,
      reportCompressedSize: false,
      rollupOptions: {
        onwarn(warning, warn) {
          // Known Nuxt 4.4 noise: transform plugins skip sourcemap output.
          if (warning.code === 'SOURCEMAP_BROKEN') return
          if (typeof warning.message === 'string' && warning.message.includes('Sourcemap is likely to be incorrect')) return
          warn(warning)
        },
        output: {
          // Vendor splits only. App-level manual chunks pulled NumberSlider
          // into the theme-creator chunk while a Vue helper stayed in the
          // settings chunk, and the two imported each other. That cycle
          // throws before mount in the release build (blank window).
          // Settings stay lazy via LazySettingsOverlay.
          manualChunks(id) {
            if (!id.includes('node_modules')) return
            // Only tool windows use it: stays with them, out of the main
            // window's start. Its path has /vue/ in it, see below.
            if (id.includes('@ui-sdk')) return
            if (id.includes('sortablejs')) return 'vendor-sortable'
            if (id.includes('@tauri-apps')) return 'vendor-tauri'
            if (id.includes('vue-i18n') || id.includes('@intlify')) return 'vendor-i18n'
            if (id.includes('/vue/') || id.includes('@vue/') || id.includes('vue-router') || id.includes('pinia')) {
              return 'vendor-vue'
            }
          },
        },
      },
    },
  },

  router: {
    options: {
      hashMode: true,
    },
  },

  app: {
    head: {
      // Until the saved language is applied; AppShell.vue keeps it in step after.
      htmlAttrs: { lang: 'en' },
      title: 'Sound Ninja',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1.0' },
      ],
      link: [
        { rel: 'icon', type: 'image/x-icon', href: '/favicon.ico' },
      ],
    },
  },

  devtools: { enabled: false },

  experimental: {
    viteEnvironmentApi: true,
  },
})
