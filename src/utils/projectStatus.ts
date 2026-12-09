/**
 * What the app shows about the state of the open project: saved or not,
 * being written, failed, in conflict with a change made elsewhere.
 *
 * Everything here is plain logic with no store and no clock of its own, so
 * the rules about what is shown when can be tested without a window.
 */
import type { CommitReport } from '~/utils/db'

/** A background save shorter than this shows nothing at all. */
export const SAVE_SHOWN_AFTER_MS = 400
/** Once shown, the save indicator stays this long, so it never just blinks. */
export const SAVE_SHOWN_AT_LEAST_MS = 600
/** Opening a project shows its dialog only when it takes longer than this. */
export const OPEN_SHOWN_AFTER_MS = 150
/** Once shown, the dialog of an open stays this long. */
export const OPEN_SHOWN_AT_LEAST_MS = 300
/** How long "Saved" stays up after a save the user asked for. */
export const SAVED_SHOWN_MS = 2000
/**
 * With autosave on, unsaved changes are shown only when they stay unsaved
 * for this long. Otherwise every edit would mark the project unsaved for
 * the fraction of a second until its autosave ran.
 */
export const UNSAVED_SHOWN_AFTER_MS = 1500

/** Steps of opening a project, in order. */
export const OPEN_PHASES = ['reading', 'locating', 'unpacking', 'finishing'] as const
/**
 * One step of opening a project. The project store names the step it has
 * reached with `reportProjectPhase`; an open starts in `reading`.
 */
export type OpenPhase = (typeof OPEN_PHASES)[number]

/** Whether `value` is one of `OPEN_PHASES`. The session hands phases on as plain strings and does not check them. */
export function isOpenPhase(value: unknown): value is OpenPhase {
  return typeof value === 'string' && (OPEN_PHASES as readonly string[]).includes(value)
}

/**
 * What the status button says. One thing at a time, the most pressing first:
 * see {@link statusBadge}.
 */
export type StatusBadge = 'saving' | 'conflict' | 'error' | 'warning' | 'saved' | 'unsaved' | 'idle'

/** The facts `statusBadge` picks from. `useProjectStatus` collects them from the stores. */
export interface StatusInput {
  /** A save is running and has been for long enough to be worth showing. */
  saving: boolean
  /** The file was changed by something else; the user has not decided yet. */
  conflict: boolean
  /** The last save failed. */
  error: boolean
  /** The last save went through, with something the user should know. */
  warning: boolean
  /** A save the user asked for has just finished, and nothing changed since. */
  justSaved: boolean
  /** The board differs from the file, and that is worth showing. */
  dirty: boolean
}

/**
 * Picks the one state to show.
 *
 * A running save comes first: it is the answer to a click on "try again" or
 * "overwrite", and showing the old trouble until it has ended would look as
 * if the click did nothing. After that, whatever needs a decision (conflict)
 * before whatever needs another try (error). Unsaved changes come before a
 * note about the last save: the note is about a file the board has moved on
 * from, and it is back once that is saved.
 */
export function statusBadge(input: StatusInput): StatusBadge {
  if (input.saving) return 'saving'
  if (input.conflict) return 'conflict'
  if (input.error) return 'error'
  if (input.dirty) return 'unsaved'
  if (input.warning) return 'warning'
  if (input.justSaved) return 'saved'
  return 'idle'
}

/** What a save that went through still has to tell the user. */
export interface SaveNotes {
  /** Why the backup of the previous version could not be written. */
  backupError: string | null
  /** Sounds too large to store in the project file; left out of it. */
  oversized: string[]
}

/**
 * The notes of one save, or null when there is nothing to tell.
 *
 * Sounds that were missing are not among them: a save the user asked for
 * reports those in a dialog of its own, and an autosave would repeat them
 * after every change.
 */
export function notesFromReport(report: CommitReport | null | undefined): SaveNotes | null {
  if (!report) return null
  const failed = report.backup === 'failed' || (!!report.backupError && !report.backupWritten)
  const backupError = failed ? (report.backupError || '') : null
  // Sorted: the backend lists them in the order of the board, and moving a
  // sound must not make a note the user has read look like a new one.
  const oversized = [...(report.oversizedAudio ?? [])].sort()
  return backupError == null && !oversized.length ? null : { backupError, oversized }
}

/** Title of the main window: the project, and a dot while it has unsaved changes. */
export function projectWindowTitle(projectName: string | null | undefined, dirty: boolean): string {
  const name = (projectName ?? '').trim()
  if (!name) return 'Sound Ninja'
  return `${name}${dirty ? ' •' : ''} – Sound Ninja`
}

interface Timers {
  set: (run: () => void, ms: number) => unknown
  clear: (handle: unknown) => void
  now: () => number
}

const realTimers: Timers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
}

/**
 * Keeps short work from flickering on screen.
 *
 * Work that ends within `showAfterMs` is never shown. Work that is shown
 * stays for `showAtLeastMs`, also when it ends right after it appeared.
 * Work that starts again while its indicator is still up keeps it up.
 */
export function createHold(
  showAfterMs: number,
  showAtLeastMs: number,
  show: (shown: boolean) => void,
  timers: Timers = realTimers,
): { start: () => void; stop: () => void; dispose: () => void } {
  let timer: unknown = null
  let shownAt: number | null = null
  let running = false

  const cancel = () => {
    if (timer != null) timers.clear(timer)
    timer = null
  }

  return {
    start() {
      if (running) return
      running = true
      // Still up from the last time: stays up, and the pending hide is off.
      cancel()
      if (shownAt != null) return
      timer = timers.set(() => {
        timer = null
        shownAt = timers.now()
        show(true)
      }, showAfterMs)
    },
    stop() {
      if (!running) return
      running = false
      cancel()
      if (shownAt == null) return
      const left = Math.max(0, showAtLeastMs - (timers.now() - shownAt))
      timer = timers.set(() => {
        timer = null
        shownAt = null
        show(false)
      }, left)
    },
    dispose() {
      cancel()
      running = false
      shownAt = null
    },
  }
}
