/**
 * The main window's part in theming: show the theme of the open project, and
 * serve the Theme Creator, which runs in a window of its own and reaches the
 * board only through events.
 */
import type { WatchStopHandle } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { useAppSettingsStore } from '~/stores/appSettings'
import { useProjectStore } from '~/stores/project'
import { joinOsPath } from '~/utils/pathPortability'
import type { Listen } from '~/utils/tauriEvents'
import {
  applyPageTheme, clearInlineThemeVars, injectThemeCss, readAppliedTheme, readPageTheme, removeThemeCss,
  type PageTheme,
} from '~/utils/themeDom'
import { getPreset, normalizeThemeId } from '~/utils/themePresets'
import { applyThemeTokens, TOKEN_CSS_VARS } from '~/utils/themeTokens'
import { publishThemeFromDom } from '~/utils/webuiHost'

/** A theme id of this form names a CSS file in the themes folder. */
const FILE_THEME = 'file:'

/** Carries the theme of the main window to the tool windows, which have no project open. */
const THEME_EVENT = 'page_theme'
/** What a tool window asks for it with when it opens. */
const THEME_REQUEST = 'page_theme_request'

function sendToToolWindows(): void {
  emit(THEME_EVENT, readPageTheme()).catch(() => {})
}

/** The theme on screen goes to everything else that shows it: browsers and tool windows. */
function shareTheme(): void {
  publishThemeFromDom()
  sendToToolWindows()
}

/**
 * The tool windows' part: shows the theme of the main window, now and after
 * every change. Not for the Theme Creator: what it previews may be
 * unreadable, and it is where that gets repaired.
 */
export async function followMainTheme(listen: Listen): Promise<void> {
  await listen<PageTheme>(THEME_EVENT, (e) => {
    if (e?.payload) applyPageTheme(e.payload)
  })
  await emit(THEME_REQUEST)
}

/** Call during setup. Nothing happens until one of the returned functions is called. */
export function useAppTheme() {
  const projectStore = useProjectStore()
  const appSettings = useAppSettingsStore()

  /**
   * Shows the theme the open project names, and passes it on to the web UI.
   * A theme file that cannot be read leaves the page as it was.
   */
  async function applyProjectTheme(): Promise<void> {
    const settings = projectStore.configFile?.settings
    const theme = normalizeThemeId(settings?.theme)
    if (theme === 'custom' || theme.startsWith(FILE_THEME)) {
      // CSS themes bring their own variables; the inline ones would outrank them.
      clearInlineThemeVars()
      if (theme === 'custom') {
        if (settings?.customCss) injectThemeCss(settings.customCss)
      } else {
        try {
          const path = joinOsPath(appSettings.themesPath, theme.slice(FILE_THEME.length))
          injectThemeCss(await invoke<string>('read_text_file_abs', { path }))
        } catch (e) {
          console.error('Failed to load persisted theme file', e)
        }
      }
      shareTheme()
      return
    }
    // Built-in themes: the project's own color settings are what counts.
    removeThemeCss()
    const preset = getPreset(theme)
    applyThemeTokens(settings as unknown as Record<string, unknown>, preset?.extras, preset?.font)
    shareTheme()
  }

  /**
   * Shows the theme anew whenever the project gets another one. A browser of
   * the web UI only changes the project; showing it is up to this window.
   */
  function followProjectTheme(): WatchStopHandle {
    const settings = () => (projectStore.configFile?.settings ?? {}) as unknown as Record<string, unknown>
    return watch(
      () => JSON.stringify(['theme', 'customCss', ...Object.keys(TOKEN_CSS_VARS)].map((key) => settings()[key])),
      () => void applyProjectTheme(),
    )
  }

  /** Answers the tool windows. The Theme Creator: live preview, the theme on screen, save and apply. */
  function listenToToolWindows(listen: Listen): void {
    // Shown while the user edits; nothing is stored.
    listen<string>('theme_preview', (e) => {
      if (!e?.payload) return
      clearInlineThemeVars()
      injectThemeCss(e.payload)
      shareTheme()
    })
    listen('theme_saved', () => applyProjectTheme())
    listen(THEME_REQUEST, sendToToolWindows)
    // The Theme Creator opens showing exactly what is on screen.
    listen('theme_request_current', () => {
      emit('theme_current', readAppliedTheme()).catch(() => {})
    })
    // "Save & apply": the project takes the theme, then shows it.
    listen<{ theme?: string }>('theme_apply', async (e) => {
      const theme = e?.payload?.theme
      if (!theme) return
      projectStore.setTheme(theme)
      removeThemeCss()
      await applyProjectTheme()
    })
  }

  return { applyProjectTheme, followProjectTheme, listenToToolWindows }
}
