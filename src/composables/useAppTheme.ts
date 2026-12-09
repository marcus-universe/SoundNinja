/**
 * The main window's part in theming: show the theme of the open project, and
 * serve the Theme Creator, which runs in a window of its own and reaches the
 * board only through events.
 */
import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { useAppSettingsStore } from '~/stores/appSettings'
import { useJsonHandelingStore } from '~/stores/jsonHandeling'
import { joinOsPath } from '~/utils/pathPortability'
import type { Listen } from '~/utils/tauriEvents'
import { clearInlineThemeVars, injectThemeCss, readAppliedTheme, removeThemeCss } from '~/utils/themeDom'
import { getPreset, normalizeThemeId } from '~/utils/themePresets'
import { applyThemeTokens } from '~/utils/themeTokens'
import { publishThemeFromDom } from '~/utils/webuiHost'

/** A theme id of this form names a CSS file in the themes folder. */
const FILE_THEME = 'file:'

/** Call during setup. Nothing happens until one of the returned functions is called. */
export function useAppTheme() {
  const jsonStore = useJsonHandelingStore()
  const appSettings = useAppSettingsStore()

  /**
   * Shows the theme the open project names, and passes it on to the web UI.
   * A theme file that cannot be read leaves the page as it was.
   */
  async function applyProjectTheme(): Promise<void> {
    const settings = jsonStore.configFile?.settings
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
      publishThemeFromDom()
      return
    }
    // Built-in themes: the project's own color settings are what counts.
    removeThemeCss()
    applyThemeTokens(settings as unknown as Record<string, unknown>, getPreset(theme)?.extras)
    publishThemeFromDom()
  }

  /** Answers the Theme Creator window: live preview, the theme on screen, save and apply. */
  function listenToThemeCreator(listen: Listen): void {
    // Shown while the user edits; nothing is stored.
    listen<string>('theme_preview', (e) => {
      if (!e?.payload) return
      clearInlineThemeVars()
      injectThemeCss(e.payload)
      publishThemeFromDom()
    })
    listen('theme_saved', () => applyProjectTheme())
    // The Theme Creator opens showing exactly what is on screen.
    listen('theme_request_current', () => {
      emit('theme_current', readAppliedTheme()).catch(() => {})
    })
    // "Save & apply": the project takes the theme, then shows it.
    listen<{ theme?: string }>('theme_apply', async (e) => {
      const theme = e?.payload?.theme
      if (!theme) return
      jsonStore.setTheme(theme)
      removeThemeCss()
      await applyProjectTheme()
    })
  }

  return { applyProjectTheme, listenToThemeCreator }
}
