import { defineStore } from 'pinia'
import { invoke } from '@tauri-apps/api/core'
import { readTextFile, rename, exists, BaseDirectory } from '@tauri-apps/plugin-fs'
import {
  getDefaultPaths,
  openAppConfigDb,
  loadSettings as loadDbSettings,
  saveSetting,
  addRecent,
  listRecent,
  removeRecent,
  trimRecent,
  type RecentProject,
} from '~/utils/appConfig'
import type Database from '@tauri-apps/plugin-sql'
import {
  DEFAULT_APP_HOTKEYS,
  parseAppHotkeys,
  type AppHotkeyAction,
} from '~/utils/hotkeys'
import { parseMidiBindings, type MidiAction, type MidiBindings, type MidiTrigger } from '~/utils/midi'
import { attachGifsnapCache } from '~/utils/gifsnap'
import { applyUiScale, clampUiScale } from '~/utils/runtime'
import { joinOsPath } from '~/utils/pathPortability'
import { asStemsDevice, asThreads, type StemsDevice } from '~/utils/stemsModels'

const DEFAULT_RECENT_LIMIT = 30

/** Offered autosave cadences in seconds. 0 = after every change. */
export const AUTOSAVE_INTERVALS = [0, 30, 60, 300, 600] as const

function normalizeAutosaveInterval(value: unknown): number {
  const n = Math.round(Number(value))
  return (AUTOSAVE_INTERVALS as readonly number[]).includes(n) ? n : 0
}

/**
 * How the window is framed. `styled`: the app draws its own title bar and
 * menu. `system`: the OS decorations and the native menu. Stored as the app
 * setting `titlebarMode`.
 */
export type TitlebarMode = 'styled' | 'system'

/**
 * Settings of the app itself, as opposed to those of a project: data
 * folders, language, window chrome, audio devices, hotkeys, the remote and
 * web UI servers, the recent projects.
 *
 * `load` reads them from the `settings` table of `app-config.db`. Each `set`
 * action changes the state and writes its row at once; some also apply the
 * value (start or stop a server, tell the audio backend, change the window
 * chrome and tell the other windows through the `sn:chrome-changed` event).
 *
 * A browser that shows the web UI never calls `load`. There the settings
 * named in `WEBUI_SETTING_KEYS` are filled in from the desktop (see
 * `webuiHost`).
 */
export const useAppSettingsStore = defineStore('appSettings', {
  state: () => ({
    projectsPath: '',
    themesPath: '',
    appConfigDbPath: '',
    navbarSide: 'left' as 'left' | 'right',
    lastProjectPath: null as string | null,
    /** Projects that got a folder of their own: old project file → the one in the folder. */
    convertedProjects: {} as Record<string, string>,
    locale: null as string | null,
    recentProjects: [] as RecentProject[],
    recentLimit: DEFAULT_RECENT_LIMIT,
    /** 'styled' = custom HTML titlebar+menu; 'system' = OS decorations + native menu */
    titlebarMode: 'styled' as TitlebarMode,
    /** When true, hide titlebar/menu chrome entirely (no drag / window controls via GUI). */
    hideTitlebar: false,
    /** Skip the "hide title bar" warning dialog on future toggles. */
    hideTitlebarSkipWarn: false,
    /** Show slide-in tooltips next to sidebar (navbar) buttons. Default on. */
    navbarTooltips: true,
    /** Show color tag badges on sound buttons. Default on. */
    showTagBadges: true,
    /** Solid title chip on GIF/image buttons (hover + active). Default on. */
    gifTitleChip: true,
    /** Two-wheel button colors (Base + Hover); rest derived. Default off. */
    basicButtonColors: false,
    /** Check GitHub Releases for a newer version on app start. Default on. */
    checkUpdatesOnStart: true,
    /** Save the project automatically after changes. Default on. */
    autosave: true,
    /** 0 = after every change, otherwise at most every N seconds. */
    autosaveIntervalSec: 0,
    /** User-supplied Klipy GIF API key (app-wide, never stored in project files). */
    klipyApiKey: '',
    /** User accepted GifSnap API requests (app-wide). */
    gifsnapConsent: false,
    /** Local background-image library (app-wide). Folder paths, extra files, hidden folder files. */
    gifLocalFolders: [] as string[],
    gifLocalFiles: [] as string[],
    gifLocalHidden: [] as string[],
    /** App-wide audio prefs (not stored in project files). */
    outputSource: 'default',
    outputHost: 'WASAPI',
    outputVolume: 1,
    asioLeftChannel: null as number | null,
    asioRightChannel: null as number | null,
    asioInLeftChannel: null as number | null,
    asioInRightChannel: null as number | null,
    /** Capture device for the Record Editor (mic or PC-audio loopback). */
    inputSource: 'default',
    inputHost: 'WASAPI',
    /** Capture gain for recording (0–2, default 1). Applied in Rust while capturing. */
    inputVolume: 1,
    /** True when the selected inputSource is a WASAPI loopback (PC Audio) device. */
    inputLoopback: false,
    /** Id of the model for voice search. Empty: the one suggested for the language. */
    speechModel: '',
    /** Id of the model for stem separation. Empty: one that is there. */
    stemsModel: '',
    /** Where stem separation computes. */
    stemsDevice: 'auto' as StemsDevice,
    /** Processor threads for stem separation. 0: the app decides. */
    stemsThreads: 0,
    /** True once audio keys exist in app-config.db (or after one-time project migrate). */
    audioMigrated: false,
    loaded: false,
    /** Remappable in-app action combos. */
    hotkeys: { ...DEFAULT_APP_HOTKEYS } as Record<AppHotkeyAction, string>,
    /** When true, sound-trigger combos register as OS-global shortcuts. */
    soundTriggersGlobal: false,
    /** Name of the MIDI device to listen to, whether it is plugged in or not. Empty: MIDI is off. */
    midiInput: '',
    /** The controller keys and faders of the app actions. Those of sounds are in the project. */
    midiBindings: {} as MidiBindings,
    /** HTTP+WS remote-control server (Companion). Off until the user enables it. */
    remoteEnabled: false,
    remotePort: 7331,
    remoteToken: '',
    remoteError: '',
    /** LAN web UI that mirrors this board in a browser. Sound still plays here. */
    webuiEnabled: false,
    webuiPort: 7332,
    webuiToken: '',
    webuiError: '',
    /** Whole-interface scale, like Blender's Resolution Scale. Not part of a theme. */
    uiScale: 1,
  }),

  getters: {
    fontsPath: (state) => joinPath(state.themesPath, 'fonts'),
  },

  actions: {
    async _db(): Promise<Database> {
      // Also before `load`: in the tool windows a part may be quicker than that.
      this.appConfigDbPath ||= (await getDefaultPaths()).appConfigDbPath
      return openAppConfigDb(this.appConfigDbPath)
    },

    async load() {
      const defaults = await getDefaultPaths()
      this.appConfigDbPath = defaults.appConfigDbPath
      const d = await openAppConfigDb(this.appConfigDbPath)

      let s = await loadDbSettings(d)
      // One-time migration from the legacy app-settings.json.
      if (!s.migrated) {
        await this.migrateFromJson(d, defaults.projectsPath)
        s = await loadDbSettings(d)
      }

      this.projectsPath = s.projectsPath || defaults.projectsPath
      this.themesPath = s.themesPath || defaults.themesPath
      this.navbarSide = s.navbarSide === 'right' ? 'right' : 'left'
      this.lastProjectPath = s.lastProjectPath || null
      try {
        const known: unknown = JSON.parse(s.convertedProjects || '{}')
        this.convertedProjects = known && typeof known === 'object' ? known as Record<string, string> : {}
      } catch {
        this.convertedProjects = {}
      }
      this.locale = s.locale || null
      this.recentLimit = s.recentLimit ? Number(s.recentLimit) || DEFAULT_RECENT_LIMIT : DEFAULT_RECENT_LIMIT
      this.titlebarMode = s.titlebarMode === 'system' ? 'system' : 'styled'
      this.hideTitlebar = s.hideTitlebar === '1' || s.hideTitlebar === 'true'
      this.hideTitlebarSkipWarn = s.hideTitlebarSkipWarn === '1' || s.hideTitlebarSkipWarn === 'true'
      // Default enabled when unset (first launch / older configs).
      this.navbarTooltips = s.navbarTooltips !== '0' && s.navbarTooltips !== 'false'
      this.showTagBadges = s.showTagBadges !== '0' && s.showTagBadges !== 'false'
      this.gifTitleChip = s.gifTitleChip !== '0' && s.gifTitleChip !== 'false'
      this.basicButtonColors = s.basicButtonColors === '1' || s.basicButtonColors === 'true'
      this.checkUpdatesOnStart = s.checkUpdatesOnStart !== '0' && s.checkUpdatesOnStart !== 'false'
      this.autosave = s.autosave !== '0' && s.autosave !== 'false'
      this.autosaveIntervalSec = normalizeAutosaveInterval(s.autosaveIntervalSec)
      this.klipyApiKey = s.klipyApiKey || ''
      this.gifsnapConsent = s.gifsnapConsent === '1' || s.gifsnapConsent === 'true'
      attachGifsnapCache(s.gifsnapSearchCache || '', async (blob) => {
        const db = await this._db()
        await saveSetting(db, 'gifsnapSearchCache', blob)
      })
      this.gifLocalFolders = parseStringList(s.gifLocalFolders)
      this.gifLocalFiles = parseStringList(s.gifLocalFiles)
      this.gifLocalHidden = parseStringList(s.gifLocalHidden)
      try {
        this.hotkeys = parseAppHotkeys(s.hotkeys ? JSON.parse(s.hotkeys) : null)
      } catch {
        this.hotkeys = { ...DEFAULT_APP_HOTKEYS }
      }
      this.soundTriggersGlobal = s.soundTriggersGlobal === '1' || s.soundTriggersGlobal === 'true'
      this.midiInput = s.midiInput ?? ''
      try {
        this.midiBindings = parseMidiBindings(s.midiBindings ? JSON.parse(s.midiBindings) : null)
      } catch {
        this.midiBindings = {}
      }
      this.remoteEnabled = s.remoteEnabled === '1' || s.remoteEnabled === 'true'
      const parsedPort = s.remotePort != null ? Number(s.remotePort) : 7331
      this.remotePort = Number.isFinite(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
        ? Math.round(parsedPort)
        : 7331
      this.remoteToken = s.remoteToken || ''
      this.remoteError = ''
      this.webuiEnabled = s.webuiEnabled === '1' || s.webuiEnabled === 'true'
      const webPort = s.webuiPort != null ? Number(s.webuiPort) : 7332
      this.webuiPort = Number.isFinite(webPort) && webPort >= 1 && webPort <= 65535
        ? Math.round(webPort)
        : 7332
      this.webuiToken = s.webuiToken || ''
      this.webuiError = ''
      this.uiScale = clampUiScale(s.uiScale != null ? Number(s.uiScale) : 1)
      applyUiScale(this.uiScale)
      this.audioMigrated = s.audioMigrated === '1' || s.audioMigrated === 'true'
        || s.outputSource != null || s.outputHost != null || s.outputVolume != null
        || s.inputSource != null || s.inputHost != null
      if (this.audioMigrated) {
        this.outputSource = s.outputSource || 'default'
        this.outputHost = s.outputHost || 'WASAPI'
        const vol = s.outputVolume != null ? Number(s.outputVolume) : 1
        this.outputVolume = Number.isFinite(vol) ? Math.max(0, Math.min(1, vol)) : 1
        this.asioLeftChannel = s.asioLeftChannel != null && s.asioLeftChannel !== ''
          ? Number(s.asioLeftChannel) : null
        this.asioRightChannel = s.asioRightChannel != null && s.asioRightChannel !== ''
          ? Number(s.asioRightChannel) : null
        this.asioInLeftChannel = s.asioInLeftChannel != null && s.asioInLeftChannel !== ''
          ? Number(s.asioInLeftChannel) : null
        this.asioInRightChannel = s.asioInRightChannel != null && s.asioInRightChannel !== ''
          ? Number(s.asioInRightChannel) : null
        if (this.asioLeftChannel != null && !Number.isFinite(this.asioLeftChannel)) this.asioLeftChannel = null
        if (this.asioRightChannel != null && !Number.isFinite(this.asioRightChannel)) this.asioRightChannel = null
        if (this.asioInLeftChannel != null && !Number.isFinite(this.asioInLeftChannel)) this.asioInLeftChannel = null
        if (this.asioInRightChannel != null && !Number.isFinite(this.asioInRightChannel)) this.asioInRightChannel = null
        this.inputSource = s.inputSource || 'default'
        this.inputHost = s.inputHost || 'WASAPI'
        const inVol = s.inputVolume != null ? Number(s.inputVolume) : 1
        this.inputVolume = Number.isFinite(inVol) ? Math.max(0, Math.min(2, inVol)) : 1
        this.inputLoopback = s.inputLoopback === '1' || s.inputLoopback === 'true'
      }

      this.speechModel = s.speechModel ?? ''
      this.takeStems(s)
      await this.refreshRecents()
      this.loaded = true
      this.applyNavbarSide()
      await this.applyWindowChrome()
      await this.applyAudioVolume()
      await this.applyInputVolume()
      await this.applyAsioChannelMap()
      return s
    },

    /** Seeds app-config.db from the legacy app-settings.json (if present) and
     *  scans the old projects folder for the recent-projects list. */
    async migrateFromJson(d: Database, defaultProjectsPath: string) {
      let projectsPath = defaultProjectsPath
      try {
        if (await exists('app-settings.json', { baseDir: BaseDirectory.AppData })) {
          const txt = await readTextFile('app-settings.json', { baseDir: BaseDirectory.AppData })
          const old = JSON.parse(txt)
          if (old.projectsPath) { await saveSetting(d, 'projectsPath', old.projectsPath); projectsPath = old.projectsPath }
          if (old.themesPath) await saveSetting(d, 'themesPath', old.themesPath)
          if (old.navbarSide) await saveSetting(d, 'navbarSide', old.navbarSide)
          if (old.lastProjectPath) await saveSetting(d, 'lastProjectPath', old.lastProjectPath)
          if (old.locale) await saveSetting(d, 'locale', old.locale)
          try {
            await rename('app-settings.json', 'app-settings.migrated.json', {
              oldPathBaseDir: BaseDirectory.AppData,
              newPathBaseDir: BaseDirectory.AppData,
            })
          } catch { /* non-critical */ }
        }
      } catch { /* no legacy settings */ }

      // Seed recents from any projects found in the old folder-based layout.
      try {
        const projs = await listProjects(projectsPath)
        for (const p of projs) await addRecent(d, p.dbPath, p.name)
      } catch { /* ignore */ }

      await saveSetting(d, 'migrated', '1')
    },

    async refreshRecents() {
      const d = await this._db()
      this.recentProjects = await listRecent(d, this.recentLimit)
      await this.pushRecentsToMenu()
    },

    async pushRecentsToMenu() {
      try {
        await invoke('set_recent_projects', {
          recents: this.recentProjects.map((r) => ({ path: r.dbPath, name: r.name })),
        })
      } catch { /* menu not available (secondary window) */ }
    },

    /** Records a project open in the recent list and as the last project. */
    async touchRecent(dbPath: string, name: string) {
      const d = await this._db()
      await addRecent(d, dbPath, name)
      await trimRecent(d, this.recentLimit)
      await this.setLastProject(dbPath)
      await this.refreshRecents()
    },

    async removeRecentProject(dbPath: string) {
      const d = await this._db()
      await removeRecent(d, dbPath)
      await this.refreshRecents()
    },

    /**
     * The project at `from` got a folder of its own, with its file at `to`.
     * The list of recent projects names that one from now on.
     */
    async rememberConverted(from: string, to: string) {
      this.convertedProjects = { ...this.convertedProjects, [from]: to }
      const d = await this._db()
      await saveSetting(d, 'convertedProjects', JSON.stringify(this.convertedProjects))
      await this.removeRecentProject(from)
    },

    async setRecentLimit(limit: number) {
      this.recentLimit = Math.max(1, Math.min(100, Math.round(limit) || DEFAULT_RECENT_LIMIT))
      const d = await this._db()
      await saveSetting(d, 'recentLimit', String(this.recentLimit))
      await trimRecent(d, this.recentLimit)
      await this.refreshRecents()
    },

    async setNavbarSide(side: 'left' | 'right') {
      this.navbarSide = side
      this.applyNavbarSide()
      const d = await this._db()
      await saveSetting(d, 'navbarSide', side)
    },

    applyNavbarSide() {
      if (typeof document === 'undefined') return
      const root = document.documentElement
      root.classList.toggle('navbar-right', this.navbarSide === 'right')
      root.classList.toggle('navbar-left', this.navbarSide !== 'right')
      root.style.setProperty('--navbar-side', this.navbarSide)
    },

    async setTitlebarMode(mode: TitlebarMode) {
      this.titlebarMode = mode === 'system' ? 'system' : 'styled'
      const d = await this._db()
      await saveSetting(d, 'titlebarMode', this.titlebarMode)
      await this.applyWindowChrome()
    },

    async setHideTitlebar(hidden: boolean) {
      this.hideTitlebar = !!hidden
      const d = await this._db()
      await saveSetting(d, 'hideTitlebar', this.hideTitlebar ? '1' : '0')
      await this.applyWindowChrome()
    },

    async setHideTitlebarSkipWarn(skip: boolean) {
      this.hideTitlebarSkipWarn = !!skip
      const d = await this._db()
      await saveSetting(d, 'hideTitlebarSkipWarn', this.hideTitlebarSkipWarn ? '1' : '0')
    },

    async setNavbarTooltips(enabled: boolean) {
      this.navbarTooltips = !!enabled
      const d = await this._db()
      await saveSetting(d, 'navbarTooltips', this.navbarTooltips ? '1' : '0')
    },

    async setShowTagBadges(enabled: boolean) {
      this.showTagBadges = !!enabled
      const d = await this._db()
      await saveSetting(d, 'showTagBadges', this.showTagBadges ? '1' : '0')
    },

    async setGifTitleChip(enabled: boolean) {
      this.gifTitleChip = !!enabled
      const d = await this._db()
      await saveSetting(d, 'gifTitleChip', this.gifTitleChip ? '1' : '0')
    },

    async setBasicButtonColors(enabled: boolean) {
      this.basicButtonColors = !!enabled
      const d = await this._db()
      await saveSetting(d, 'basicButtonColors', this.basicButtonColors ? '1' : '0')
    },

    async setCheckUpdatesOnStart(enabled: boolean) {
      this.checkUpdatesOnStart = !!enabled
      const d = await this._db()
      await saveSetting(d, 'checkUpdatesOnStart', this.checkUpdatesOnStart ? '1' : '0')
    },

    async setAutosave(enabled: boolean) {
      this.autosave = !!enabled
      const d = await this._db()
      await saveSetting(d, 'autosave', this.autosave ? '1' : '0')
    },

    async setAutosaveIntervalSec(seconds: number) {
      this.autosaveIntervalSec = normalizeAutosaveInterval(seconds)
      const d = await this._db()
      await saveSetting(d, 'autosaveIntervalSec', String(this.autosaveIntervalSec))
    },

    async setHotkeys(hotkeys: Record<AppHotkeyAction, string>) {
      this.hotkeys = { ...DEFAULT_APP_HOTKEYS, ...hotkeys }
      const d = await this._db()
      await saveSetting(d, 'hotkeys', JSON.stringify(this.hotkeys))
    },

    async setAppHotkey(action: AppHotkeyAction, combo: string) {
      this.hotkeys = { ...this.hotkeys, [action]: combo }
      const d = await this._db()
      await saveSetting(d, 'hotkeys', JSON.stringify(this.hotkeys))
    },

    async setSoundTriggersGlobal(enabled: boolean) {
      this.soundTriggersGlobal = !!enabled
      const d = await this._db()
      await saveSetting(d, 'soundTriggersGlobal', this.soundTriggersGlobal ? '1' : '0')
    },

    async setMidiInput(name: string) {
      this.midiInput = name
      const d = await this._db()
      await saveSetting(d, 'midiInput', name)
    },

    /** Binds an app action to a controller message, or takes the binding away with null. */
    async setMidiBinding(action: MidiAction, trigger: MidiTrigger | null) {
      const { [action]: _old, ...rest } = this.midiBindings
      this.midiBindings = trigger ? { ...rest, [action]: trigger } : rest
      const d = await this._db()
      await saveSetting(d, 'midiBindings', JSON.stringify(this.midiBindings))
    },

    async setRemoteEnabled(enabled: boolean) {
      this.remoteEnabled = !!enabled
      const d = await this._db()
      await saveSetting(d, 'remoteEnabled', this.remoteEnabled ? '1' : '0')
      await this.applyRemote()
    },

    async setRemotePort(port: number) {
      const next = Number.isFinite(port) ? Math.max(1, Math.min(65535, Math.round(port))) : 7331
      this.remotePort = next
      const d = await this._db()
      await saveSetting(d, 'remotePort', String(this.remotePort))
      if (this.remoteEnabled) await this.applyRemote()
    },

    async setRemoteToken(token: string) {
      this.remoteToken = (token || '').trim()
      const d = await this._db()
      await saveSetting(d, 'remoteToken', this.remoteToken)
      if (this.remoteEnabled) await this.applyRemote()
    },

    /** Start or stop the Rust remote server to match stored prefs. */
    async applyRemote() {
      const { remoteStart, remoteStop } = await import('~/utils/remote')
      this.remoteError = ''
      try {
        if (this.remoteEnabled) {
          await remoteStart(this.remotePort, this.remoteToken)
        } else {
          await remoteStop()
        }
      } catch (e) {
        this.remoteError = e instanceof Error ? e.message : String(e)
        throw e
      }
    },

    async setWebuiEnabled(enabled: boolean) {
      this.webuiEnabled = !!enabled
      const d = await this._db()
      await saveSetting(d, 'webuiEnabled', this.webuiEnabled ? '1' : '0')
      await this.applyWebui()
    },

    async setWebuiPort(port: number) {
      const next = Number.isFinite(port) ? Math.max(1, Math.min(65535, Math.round(port))) : 7332
      this.webuiPort = next
      const d = await this._db()
      await saveSetting(d, 'webuiPort', String(this.webuiPort))
      if (this.webuiEnabled) await this.applyWebui()
    },

    async setWebuiToken(token: string) {
      this.webuiToken = (token || '').trim()
      const d = await this._db()
      await saveSetting(d, 'webuiToken', this.webuiToken)
      if (this.webuiEnabled) await this.applyWebui()
    },

    async setUiScale(scale: number) {
      this.uiScale = clampUiScale(scale)
      applyUiScale(this.uiScale)
      const d = await this._db()
      await saveSetting(d, 'uiScale', String(this.uiScale))
      try {
        const { emit } = await import('@tauri-apps/api/event')
        await emit('sn:chrome-changed', { uiScale: this.uiScale })
      } catch { /* non-tauri */ }
    },

    /** Start or stop the browser mirror. Generates an access code the first time. */
    async applyWebui() {
      const { webuiStart, webuiStop, makeWebToken } = await import('~/utils/webui')
      this.webuiError = ''
      try {
        if (this.webuiEnabled) {
          if (!this.webuiToken) {
            this.webuiToken = makeWebToken()
            const d = await this._db()
            await saveSetting(d, 'webuiToken', this.webuiToken)
          }
          const status = await webuiStart(this.webuiPort, this.webuiToken)
          if (status.token && status.token !== this.webuiToken) {
            this.webuiToken = status.token
            const d = await this._db()
            await saveSetting(d, 'webuiToken', this.webuiToken)
          }
        } else {
          await webuiStop()
        }
      } catch (e) {
        this.webuiError = e instanceof Error ? e.message : String(e)
        throw e
      }
    },

    async setKlipyApiKey(key: string) {
      this.klipyApiKey = (key || '').trim()
      const d = await this._db()
      await saveSetting(d, 'klipyApiKey', this.klipyApiKey)
    },

    async setGifsnapConsent(allowed: boolean) {
      this.gifsnapConsent = !!allowed
      const d = await this._db()
      await saveSetting(d, 'gifsnapConsent', this.gifsnapConsent ? '1' : '0')
    },

    async setGifLocalLibrary(partial: {
      folders?: string[]
      files?: string[]
      hidden?: string[]
    }) {
      if (partial.folders) this.gifLocalFolders = uniquePaths(partial.folders)
      if (partial.files) this.gifLocalFiles = uniquePaths(partial.files)
      if (partial.hidden) this.gifLocalHidden = uniquePaths(partial.hidden)
      const d = await this._db()
      await saveSetting(d, 'gifLocalFolders', JSON.stringify(this.gifLocalFolders))
      await saveSetting(d, 'gifLocalFiles', JSON.stringify(this.gifLocalFiles))
      await saveSetting(d, 'gifLocalHidden', JSON.stringify(this.gifLocalHidden))
    },

    /** CSS --topbar_height only. Does not touch OS decorations or emit events. */
    async applyChromeCss() {
      if (typeof document === 'undefined') return
      const hidden = this.hideTitlebar
      const showStyled = !hidden && this.titlebarMode === 'styled'
      let topbar = '0px'
      if (showStyled) {
        let isMain = true
        try {
          const { getCurrentWindow } = await import('@tauri-apps/api/window')
          isMain = getCurrentWindow().label === 'main'
        } catch { /* non-tauri */ }
        topbar = isMain ? '5.6rem' : '3rem'
      }
      document.documentElement.style.setProperty('--topbar_height', topbar)
    },

    /** Apply chrome prefs received from another window (no OS re-invoke, no re-emit). */
    async applyChromeFromEvent(payload: { titlebarMode?: TitlebarMode; hideTitlebar?: boolean; uiScale?: number }) {
      if (payload.titlebarMode === 'system' || payload.titlebarMode === 'styled') {
        this.titlebarMode = payload.titlebarMode
      }
      if (typeof payload.hideTitlebar === 'boolean') {
        this.hideTitlebar = payload.hideTitlebar
      }
      if (typeof payload.uiScale === 'number') {
        this.uiScale = clampUiScale(payload.uiScale)
        applyUiScale(this.uiScale)
      }
      await this.applyChromeCss()
    },

    /** Syncs OS decorations/native menu + CSS --topbar_height with stored chrome prefs. */
    async applyWindowChrome() {
      const nativeChrome = this.titlebarMode === 'system'
      const hidden = this.hideTitlebar
      try {
        await invoke('set_window_chrome', { nativeChrome, hidden })
      } catch (e) {
        console.error('set_window_chrome failed', e)
      }
      await this.applyChromeCss()
      try {
        const { emit } = await import('@tauri-apps/api/event')
        await emit('sn:chrome-changed', {
          titlebarMode: this.titlebarMode,
          hideTitlebar: this.hideTitlebar,
        })
      } catch { /* non-tauri */ }
    },

    /** Pushes master volume into the Rust audio engine. */
    async applyAudioVolume() {
      try {
        await invoke('set_output_volume', { volume: this.outputVolume })
      } catch (e) {
        console.error('set_output_volume failed', e)
      }
    },

    async applyInputVolume() {
      try {
        await invoke('set_input_volume', { volume: this.inputVolume })
      } catch (e) {
        console.error('set_input_volume failed', e)
      }
    },

    /** Slider drag: update the live mix without a settings-db write. */
    applyOutputVolumeLive(volume: number) {
      const vol = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1
      this.outputVolume = vol
      return this.applyAudioVolume()
    },

    applyInputVolumeLive(volume: number) {
      const vol = Number.isFinite(volume) ? Math.max(0, Math.min(2, volume)) : 1
      this.inputVolume = vol
      return this.applyInputVolume()
    },

    /**
     * One-time copy of audio prefs from a project settings object into app-config.db.
     * Call after the first project open when audioMigrated is still false.
     */
    async migrateAudioFromProject(projectSettings: {
      outputSource?: string
      outputHost?: string
      outputVolume?: number
      asioLeftChannel?: number
      asioRightChannel?: number
    } | null | undefined) {
      if (this.audioMigrated) return
      if (projectSettings) {
        if (projectSettings.outputSource) this.outputSource = projectSettings.outputSource
        if (projectSettings.outputHost) this.outputHost = projectSettings.outputHost
        if (typeof projectSettings.outputVolume === 'number' && Number.isFinite(projectSettings.outputVolume)) {
          this.outputVolume = Math.max(0, Math.min(1, projectSettings.outputVolume))
        }
        if (typeof projectSettings.asioLeftChannel === 'number') {
          this.asioLeftChannel = projectSettings.asioLeftChannel
        }
        if (typeof projectSettings.asioRightChannel === 'number') {
          this.asioRightChannel = projectSettings.asioRightChannel
        }
      }
      await this.persistAudioSettings()
      await this.applyAudioVolume()
      await this.applyAsioChannelMap()
    },

    async persistAudioSettings() {
      const d = await this._db()
      await saveSetting(d, 'outputSource', this.outputSource || 'default')
      await saveSetting(d, 'outputHost', this.outputHost || 'WASAPI')
      await saveSetting(d, 'outputVolume', String(this.outputVolume))
      await saveSetting(d, 'asioLeftChannel', this.asioLeftChannel != null ? String(this.asioLeftChannel) : '')
      await saveSetting(d, 'asioRightChannel', this.asioRightChannel != null ? String(this.asioRightChannel) : '')
      await saveSetting(d, 'asioInLeftChannel', this.asioInLeftChannel != null ? String(this.asioInLeftChannel) : '')
      await saveSetting(d, 'asioInRightChannel', this.asioInRightChannel != null ? String(this.asioInRightChannel) : '')
      await saveSetting(d, 'inputSource', this.inputSource || 'default')
      await saveSetting(d, 'inputHost', this.inputHost || 'WASAPI')
      await saveSetting(d, 'inputVolume', String(this.inputVolume))
      await saveSetting(d, 'inputLoopback', this.inputLoopback ? '1' : '0')
      await saveSetting(d, 'audioMigrated', '1')
      this.audioMigrated = true
    },

    async setSpeechModel(id: string) {
      this.speechModel = id
      await saveSetting(await this._db(), 'speechModel', id)
    },

    takeStems(s: Record<string, string>) {
      this.stemsModel = s.stemsModel ?? ''
      this.stemsDevice = asStemsDevice(s.stemsDevice)
      this.stemsThreads = asThreads(s.stemsThreads)
    },

    /** The settings and the Record Editor are windows of their own, and both can change these. */
    async reloadStems() {
      this.takeStems(await loadDbSettings(await this._db()))
    },

    async setStems(key: 'stemsModel' | 'stemsDevice' | 'stemsThreads', value: string) {
      this.takeStems({
        stemsModel: this.stemsModel,
        stemsDevice: this.stemsDevice,
        stemsThreads: String(this.stemsThreads),
        [key]: value,
      })
      await saveSetting(await this._db(), key, value)
    },

    async setOutputSource(source: string) {
      this.outputSource = source || 'default'
      const d = await this._db()
      await saveSetting(d, 'outputSource', this.outputSource)
      if (!this.audioMigrated) {
        await saveSetting(d, 'audioMigrated', '1')
        this.audioMigrated = true
      }
    },

    async setOutputHost(host: string) {
      this.outputHost = host || 'WASAPI'
      const d = await this._db()
      await saveSetting(d, 'outputHost', this.outputHost)
      if (!this.audioMigrated) {
        await saveSetting(d, 'audioMigrated', '1')
        this.audioMigrated = true
      }
      await this.applyAsioChannelMap()
    },

    async setInputSource(source: string, loopback = false) {
      this.inputSource = source || 'default'
      this.inputLoopback = !!loopback
      const d = await this._db()
      await saveSetting(d, 'inputSource', this.inputSource)
      await saveSetting(d, 'inputLoopback', this.inputLoopback ? '1' : '0')
      if (!this.audioMigrated) {
        await saveSetting(d, 'audioMigrated', '1')
        this.audioMigrated = true
      }
    },

    async setInputHost(host: string) {
      this.inputHost = host || 'WASAPI'
      const d = await this._db()
      await saveSetting(d, 'inputHost', this.inputHost)
      if (!this.audioMigrated) {
        await saveSetting(d, 'audioMigrated', '1')
        this.audioMigrated = true
      }
    },

    async setInputVolume(volume: number) {
      const vol = Number.isFinite(volume) ? Math.max(0, Math.min(2, volume)) : 1
      this.inputVolume = vol
      const d = await this._db()
      await saveSetting(d, 'inputVolume', String(vol))
      if (!this.audioMigrated) {
        await saveSetting(d, 'audioMigrated', '1')
        this.audioMigrated = true
      }
      await this.applyInputVolume()
    },

    async setOutputVolume(volume: number) {
      const vol = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1
      this.outputVolume = vol
      const d = await this._db()
      await saveSetting(d, 'outputVolume', String(vol))
      if (!this.audioMigrated) {
        await saveSetting(d, 'audioMigrated', '1')
        this.audioMigrated = true
      }
      await this.applyAudioVolume()
    },

    async applyAsioChannelMap() {
      const enabled = (this.outputHost || '').toLowerCase() === 'asio'
      try {
        await invoke('set_asio_channel_map', {
          enabled,
          outLeft: this.asioLeftChannel ?? 0,
          outRight: this.asioRightChannel ?? 1,
          inLeft: this.asioInLeftChannel ?? 0,
          inRight: this.asioInRightChannel ?? 1,
        })
      } catch (e) {
        console.error('set_asio_channel_map failed', e)
      }
    },

    async setAsioOutputChannels(left: number | null, right: number | null) {
      const toIdx = (v: number | null) => {
        if (v == null) return null
        const n = Number(v)
        return Number.isFinite(n) ? Math.max(0, Math.round(n)) : null
      }
      const l = toIdx(left)
      const r = toIdx(right)
      this.asioLeftChannel = l
      this.asioRightChannel = r
      const d = await this._db()
      await saveSetting(d, 'asioLeftChannel', l != null ? String(l) : '')
      await saveSetting(d, 'asioRightChannel', r != null ? String(r) : '')
      if (!this.audioMigrated) {
        await saveSetting(d, 'audioMigrated', '1')
        this.audioMigrated = true
      }
      await this.applyAsioChannelMap()
    },

    async setAsioInputChannels(left: number | null, right: number | null) {
      const toIdx = (v: number | null) => {
        if (v == null) return null
        const n = Number(v)
        return Number.isFinite(n) ? Math.max(0, Math.round(n)) : null
      }
      const l = toIdx(left)
      const r = toIdx(right)
      this.asioInLeftChannel = l
      this.asioInRightChannel = r
      const d = await this._db()
      await saveSetting(d, 'asioInLeftChannel', l != null ? String(l) : '')
      await saveSetting(d, 'asioInRightChannel', r != null ? String(r) : '')
      if (!this.audioMigrated) {
        await saveSetting(d, 'audioMigrated', '1')
        this.audioMigrated = true
      }
      await this.applyAsioChannelMap()
    },

    async setAsioChannels(left: number | null, right: number | null) {
      await this.setAsioOutputChannels(left, right)
    },

    async setLastProject(path: string | null) {
      this.lastProjectPath = path
      const d = await this._db()
      await saveSetting(d, 'lastProjectPath', path ?? '')
    },

    async setLocale(locale: string | null) {
      this.locale = locale
      const d = await this._db()
      await saveSetting(d, 'locale', locale ?? '')
    },

    /** Relocates projects/themes folder. mode: 'copy' | 'blank'. */
    async relocate(kind: 'projects' | 'themes', target: string, mode: 'copy' | 'blank') {
      const oldPath = kind === 'projects' ? this.projectsPath : this.themesPath
      const newPath = await invoke<string>('relocate_data', { oldPath, target, mode })
      const d = await this._db()
      if (kind === 'projects') {
        this.projectsPath = newPath
        await saveSetting(d, 'projectsPath', newPath)
      } else {
        this.themesPath = newPath
        await saveSetting(d, 'themesPath', newPath)
      }
      return newPath
    },
  },
})

/** `child` under `base`; a base that is not known yet leaves the child as it is. */
function joinPath(base: string, child: string): string {
  return base ? joinOsPath(base, child) : child
}

function parseStringList(raw: string | undefined): string[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw)
    if (!Array.isArray(v)) return []
    return uniquePaths(v.filter((x): x is string => typeof x === 'string'))
  } catch {
    return []
  }
}

function normPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

function uniquePaths(list: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const p = raw.trim()
    if (!p) continue
    const key = normPath(p)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(p)
  }
  return out
}
