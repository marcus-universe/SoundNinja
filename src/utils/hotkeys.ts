/**
 * App actions the user can bind a key combination to in Settings. The names
 * are the keys of the `hotkeys` object in the app settings.
 */
export const APP_HOTKEY_ACTIONS = [
  'save',
  'saveAs',
  'undo',
  'redo',
  'search',
  'stopAll',
] as const

/** Name of one bindable app action. */
export type AppHotkeyAction = (typeof APP_HOTKEY_ACTIONS)[number]

/**
 * The combination of each action until the user sets another, written the
 * way `eventToCombo` writes it. An empty string means the action has no key.
 */
export const DEFAULT_APP_HOTKEYS: Record<AppHotkeyAction, string> = {
  save: 'Ctrl+S',
  saveAs: 'Ctrl+Shift+S',
  undo: 'Ctrl+Z',
  redo: 'Ctrl+Shift+Z',
  search: 'Ctrl+F',
  stopAll: '',
}

/**
 * A key combination that plays a sound: one entry of the project setting
 * `soundHotkeys`. `soundId` is the sound's `SoundFile.id`, not its path. A
 * row with an empty `combo` or `soundId` is still being filled in and
 * triggers nothing.
 */
export interface SoundHotkey {
  id: string
  soundId: string
  combo: string
}

let capturing = false

/**
 * Says that Settings is waiting for a key combination to bind. While it is,
 * no shortcut runs: Ctrl+S is recorded instead of saving the project, and
 * the search shortcut can be recorded at all.
 */
export function setHotkeyCapture(on: boolean): void {
  capturing = on
}

/** Whether Settings is recording a key combination (see {@link setHotkeyCapture}). */
export function hotkeyCaptureActive(): boolean {
  return capturing
}

const MOD_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'OS'])

function normalizeKey(e: KeyboardEvent): string | null {
  if (MOD_KEYS.has(e.key)) return null
  const code = e.code || ''
  if (code.startsWith('Numpad')) return code
  if (/^F\d{1,2}$/.test(e.key)) return e.key
  if (e.key === ' ') return 'Space'
  if (e.key === 'Escape') return 'Escape'
  if (e.key === 'Backspace') return 'Backspace'
  if (e.key === 'Delete') return 'Delete'
  if (e.key === 'Enter') return 'Enter'
  if (e.key === 'Tab') return 'Tab'
  if (e.key.startsWith('Arrow')) return e.key
  if (e.key.length === 1) return e.key.toUpperCase()
  if (code.startsWith('Key') && code.length === 4) return code.slice(3)
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5)
  return e.key.length ? e.key : null
}

/** Canonical combo, e.g. `Ctrl+Shift+K`, `F8`, `Numpad1`. */
export function eventToCombo(e: KeyboardEvent): string | null {
  const key = normalizeKey(e)
  if (!key) return null
  const parts: string[] = []
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey && key !== 'Shift') parts.push('Shift')
  parts.push(key)
  return parts.join('+')
}

/**
 * Reads the stored `hotkeys` setting. Every action whose stored value is a
 * string takes that value, the empty string included; every other action
 * keeps its default. Anything that is not an object gives the defaults.
 */
export function parseAppHotkeys(raw: unknown): Record<AppHotkeyAction, string> {
  const out = { ...DEFAULT_APP_HOTKEYS }
  if (!raw || typeof raw !== 'object') return out
  const obj = raw as Record<string, unknown>
  for (const key of APP_HOTKEY_ACTIONS) {
    if (typeof obj[key] === 'string') out[key] = obj[key] as string
  }
  return out
}

/** Random id for a new sound trigger row: 12 hex characters. */
export function newHotkeyRowId(): string {
  const buf = new Uint8Array(6)
  crypto.getRandomValues(buf)
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
}
