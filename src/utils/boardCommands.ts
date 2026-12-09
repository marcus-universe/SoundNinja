/**
 * Commands to the board from outside it: hotkeys, the Companion API, the web
 * UI, the menu.
 *
 * The board and the search field listen for these on `window`. The senders
 * know a sound only by its id; which button that is, on which tab and with
 * which volume, is the board's business.
 */
import { invoke } from '@tauri-apps/api/core'

/** Event names, for the components that listen. */
export const BOARD_EVENTS = {
  play: 'sn:play-sound-id',
  stop: 'sn:stop-sound-id',
  stopAll: 'sn:stop-all',
  search: 'sn:activate-search',
} as const

/** Plays the sound as a click on its button would. Nothing happens without an id. */
export function requestPlay(soundId: string | null | undefined): void {
  if (!soundId) return
  window.dispatchEvent(new CustomEvent(BOARD_EVENTS.play, { detail: soundId }))
}

/** Stops one sound. Nothing happens without an id. */
export function requestStop(soundId: string | null | undefined): void {
  if (!soundId) return
  window.dispatchEvent(new CustomEvent(BOARD_EVENTS.stop, { detail: soundId }))
}

/**
 * Stops everything. The backend is told directly, so the sound ends even
 * when the board is not on screen; the event lets the buttons go dark.
 */
export function requestStopAll(): void {
  invoke('stop_all').catch(() => {})
  window.dispatchEvent(new CustomEvent(BOARD_EVENTS.stopAll))
}

/** Opens the search field and puts the cursor in it. */
export function requestSearch(): void {
  window.dispatchEvent(new CustomEvent(BOARD_EVENTS.search))
}
