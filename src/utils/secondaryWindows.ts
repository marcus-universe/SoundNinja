import { invoke } from '@tauri-apps/api/core'
import { tt } from '~/utils/tt'

/**
 * What a tool window is built from. Sent to the Tauri command
 * `open_tool_window`, whose Rust `ToolWindowSpec` it mirrors; the
 * `decorations` field of that struct is added by `openSecondaryWindow`.
 *
 * `label` identifies the window: while one with that label exists it is
 * shown again and the rest of the spec is ignored. `url` is a route of the
 * app. Sizes are inner sizes; a minimum applies only when both `minWidth`
 * and `minHeight` are given. `title` is only used for a label
 * `openSecondaryWindow` has no translated title for.
 */
export type SecondaryWindowSpec = {
  label: string
  url: string
  title: string
  width: number
  height: number
  minWidth?: number
  minHeight?: number
}

/** The Record Editor window, opened from the player bar. Its label also selects the translated title in `openSecondaryWindow`. */
export const RECORD_EDITOR: SecondaryWindowSpec = {
  label: 'record-editor',
  url: '#/record-editor',
  title: 'Record Editor',
  width: 960,
  height: 780,
  minWidth: 720,
  minHeight: 560,
}

/** The Theme Creator window, opened from the settings. */
export const THEME_CREATOR: SecondaryWindowSpec = {
  label: 'theme-creator',
  url: '#/theme-creator',
  title: 'Theme Creator',
  width: 940,
  height: 720,
  minWidth: 720,
  minHeight: 560,
}

/** The Now Playing window, opened from the player bar. */
export const PLAYING_LIST: SecondaryWindowSpec = {
  label: 'playing-list',
  url: '#/playing-list',
  title: 'Now Playing',
  width: 520,
  height: 560,
  minWidth: 380,
  minHeight: 320,
}

const inflight = new Map<string, Promise<void>>()

/** Match main-window chrome prefs when spawning tool windows. */
function chromeDecorations(): boolean {
  try {
    const s = useAppSettingsStore()
    return s.titlebarMode === 'system' && !s.hideTitlebar
  } catch {
    return false
  }
}

/**
 * Show + focus a tool window, creating it if needed.
 *
 * Creation happens in Rust (`open_tool_window`): a window built from JS gets
 * wry's default WebView2 command line, which no longer matches the environment
 * the main window created, and WebView2 then silently drops the window.
 */
export async function openSecondaryWindow(spec: SecondaryWindowSpec): Promise<void> {
  const pending = inflight.get(spec.label)
  if (pending) return pending

  const titleKey =
    spec.label === 'record-editor'
      ? 'windows.recordEditor'
      : spec.label === 'theme-creator'
        ? 'windows.themeCreator'
        : spec.label === 'playing-list'
          ? 'windows.playingList'
          : ''
  const open = invoke('open_tool_window', {
    spec: {
      label: spec.label,
      url: spec.url,
      title: titleKey ? tt(titleKey) : spec.title,
      width: spec.width,
      height: spec.height,
      minWidth: spec.minWidth ?? null,
      minHeight: spec.minHeight ?? null,
      decorations: chromeDecorations(),
    },
  }).finally(() => {
    inflight.delete(spec.label)
  }) as Promise<void>

  inflight.set(spec.label, open)
  return open
}
