/** Browser mirror vs the desktop webview. The bridge script sets the flag before the SPA boots. */

/** `localStorage` key for the interface scale of a browser that shows the web UI. Each device keeps its own. */
export const REMOTE_SCALE_KEY = 'sn-remote-ui-scale'
/** `localStorage` key for the language chosen in such a browser. Without it the browser takes over the desktop's language. */
export const REMOTE_LOCALE_KEY = 'sn-remote-locale'
/** `localStorage` key for "keep screen on" in such a browser; `'1'` is on. Read by `syncWakeLock`. */
export const REMOTE_WAKE_KEY = 'sn-remote-wake'

type RemoteWindow = Window & { __SN_REMOTE__?: boolean }

/**
 * True when the app runs in a browser as the web UI, false in the desktop
 * window. Does not change while the page lives.
 *
 * In a browser the board is a mirror of the desktop's (see `webuiHost`):
 * the project store saves nothing there, and parts of the interface that
 * need the desktop are hidden.
 */
export const isRemote =
  import.meta.client
  && typeof window !== 'undefined'
  && !!(window as RemoteWindow).__SN_REMOTE__

/**
 * Whether the page in `win` has something to talk to: the desktop app's
 * bridge, or the desktop behind the web UI. Neither is there when the dev
 * server's address is opened in an ordinary browser.
 */
export function hasHostIn(win: object): boolean {
  return '__TAURI_INTERNALS__' in win || !!(win as RemoteWindow).__SN_REMOTE__
}

/** {@link hasHostIn} for this page. Does not change while the page lives. */
export const hasHost =
  import.meta.client
  && typeof window !== 'undefined'
  && hasHostIn(window)

/** Brings an interface scale into 0.5 to 2, rounded to two decimals. Anything that is not a finite number gives 1. */
export function clampUiScale(n: number): number {
  if (!Number.isFinite(n)) return 1
  return Math.min(2, Math.max(0.5, Math.round(n * 100) / 100))
}

/** Sets the CSS variable `--ui-scale` on the root element to the clamped scale and returns it. Stores nothing. */
export function applyUiScale(n: number): number {
  const v = clampUiScale(n)
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--ui-scale', String(v))
  }
  return v
}

let wakeLock: WakeLockSentinel | null = null

/**
 * Web UI only: requests or releases the screen wake lock, according to
 * `REMOTE_WAKE_KEY`. Does nothing in the desktop window and in a browser
 * without the Wake Lock API; a request the browser denies is ignored.
 * `bootRemoteSession` calls it at start and whenever the page becomes
 * visible again.
 */
export async function syncWakeLock(): Promise<void> {
  if (!isRemote || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return
  const on = localStorage.getItem(REMOTE_WAKE_KEY) === '1'
  if (!on) {
    try { await wakeLock?.release() } catch { /* already released */ }
    wakeLock = null
    return
  }
  try {
    wakeLock = await navigator.wakeLock.request('screen')
  } catch { /* browser denied it */ }
}
