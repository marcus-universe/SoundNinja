/**
 * A sound of the board in the Record Editor: how the main window hands it
 * over, and what comes back.
 *
 * The editor is a window of its own that may not be there yet, or still be
 * loading. So the sound is sent right away, and kept until the editor says it
 * has it: one that has just started asks for it.
 */
import { emit } from '@tauri-apps/api/event'
import { openSecondaryWindow, RECORD_EDITOR } from '~/utils/secondaryWindows'
import type { Listen } from '~/utils/tauriEvents'

/** Payload of `record_edit`: the sound to open. */
export interface SoundEdit {
  /** Tells one request from another; the same one may arrive twice. */
  request: string
  soundId: string
  /** Session of the project it is from. Another project can have a sound with the same id. */
  session: number
  name: string
  path: string
}

/** Payload of `record_replace`: the edited audio for a button. The file stays the editor's. */
export interface SoundReplace {
  soundId: string
  session: number
  path: string
}

/** Payload of `record_replaced`, the answer to it. */
export interface SoundReplaced {
  /** What the sound is called on the board now. */
  name: string
  /** It is not on the board any longer, or another project is open. */
  gone?: boolean
  error?: string
}

let wanted: SoundEdit | null = null
let made = 0

/** Opens the Record Editor with a sound in it. */
export async function editSound(sound: Omit<SoundEdit, 'request'>): Promise<void> {
  const mine: SoundEdit = { ...sound, request: `${Date.now()}-${++made}` }
  wanted = mine
  try {
    await openSecondaryWindow(RECORD_EDITOR)
    if (wanted === mine) await emit('record_edit', mine)
  } catch (error) {
    if (wanted === mine) wanted = null
    throw error
  }
}

/** The main window's side: answers an editor that asks whether there is something to open. */
export function answerSoundEdits(listen: Listen): void {
  listen('record_request_edit', () => {
    if (wanted) emit('record_edit', wanted).catch(() => {})
  })
  listen<string>('record_edit_taken', (e) => {
    if (wanted?.request === e.payload) wanted = null
  })
}

/** Memory in bytes, from the error of a sound that is too long to open. `null` for any other error. */
export function soundTooLong(error: unknown): { free: number; needed: number } | null {
  const found = /SOUND_TOO_LONG:(\d+):(\d+)/.exec(String(error))
  return found ? { free: Number(found[1]), needed: Number(found[2]) } : null
}

/**
 * A file name for the next version of a sound whose file is called `file`:
 * `boom.mp3` → `boom.wav`, `boom (2).wav`, … `taken` has the names, in lower
 * case, that are in use on the board or in one of its undo steps.
 */
export function versionName(file: string, taken: ReadonlySet<string>): string {
  const stem = file.replace(/\.[^.]+$/, '').replace(/ \(\d+\)$/, '') || 'sound'
  let name = `${stem}.wav`
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${stem} (${n}).wav`
  return name
}
