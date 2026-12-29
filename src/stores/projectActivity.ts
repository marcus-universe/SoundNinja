/**
 * What is happening to the open project right now, for the UI to show.
 *
 * The project store decides what is saved and when; the session
 * (`utils/projectSession`) decides in which order. This store only listens
 * to both and turns what it hears into something that can be shown without
 * flicker: which operation runs, how far it is, whether a save just ended
 * and what it had to say. Nothing here changes a project.
 */
import { defineStore } from 'pinia'
import { toRaw } from 'vue'
import type { CommitReport } from '~/utils/db'
import type { CopyProgress, ProjectOpKind } from '~/utils/projectSession'
import {
  OPEN_PHASES,
  UNSAVED_SHOWN_AFTER_MS,
  OPEN_SHOWN_AFTER_MS,
  OPEN_SHOWN_AT_LEAST_MS,
  SAVED_SHOWN_MS,
  SAVE_SHOWN_AFTER_MS,
  SAVE_SHOWN_AT_LEAST_MS,
  createHold,
  isOpenPhase,
  notesFromReport,
  type OpenPhase,
  type SaveNotes,
} from '~/utils/projectStatus'
import {
  applySaveProgress,
  initialSaveProgress,
  type SaveProgress,
  type SaveProgressEvent,
} from '~/utils/saveProgress'

/** Operations that write the project file. */
const SAVES: readonly ProjectOpKind[] = ['save', 'saveAs']
/**
 * Operations shown as "opening a project". An import writes a new project
 * and a restore puts a backup in place: neither is what that dialog says,
 * and both are followed by an open of their own.
 */
const LOADS: readonly ProjectOpKind[] = ['open']

/**
 * The project operation that runs now and what is known of its progress.
 * `save` and `measured` are only kept up to date for a save or Save As,
 * `phase` only for an open.
 */
export interface RunningOp {
  kind: ProjectOpKind
  /** Progress of a save, as far as the backend reports it. */
  save: SaveProgress
  /** True once the backend sent progress for this save. */
  measured: boolean
  /** Step of an open. */
  phase: OpenPhase
}

/** An export or import of a whole soundboard archive. */
export interface Transfer {
  title: string
  label: string
  percent: number
}

/** What the one progress dialog shows, if it is up. */
export type ProgressDialog =
  | { kind: 'transfer'; title: string; label: string; percent: number }
  | { kind: 'saving'; phase: SaveProgress['phase']; percent: number | null }
  | { kind: 'opening'; phase: OpenPhase }
  | { kind: 'copying'; done: number; total: number; percent: number }

type Hold = ReturnType<typeof createHold>
interface Private {
  saveHold: Hold
  openHold: Hold
  savedTimer: ReturnType<typeof setTimeout> | null
  unsavedTimer: ReturnType<typeof setTimeout> | null
  /** The notes the user has read, so the same ones are not raised again. */
  readNotes: string | null
  /** What was known about the project open before, in case it comes back. */
  shelved: { session: number; notes: SaveNotes | null; readNotes: string | null } | null
}

const sameNotes = (notes: SaveNotes | null): string | null => (notes ? JSON.stringify(notes) : null)
// Keyed by the raw store: `this` in an action can be a different proxy on
// every call. Keyed by the proxy, each call got timers of its own, and the
// call that ended an operation could not cancel the one that started it (the
// "Opening project" dialog then stayed up for good).
const privates = new WeakMap<object, Private>()

/**
 * The store described at the top of this file. `startProjectActivity`
 * (`utils/projectActivity`), started once by the main window, calls its
 * actions whenever the session or the project store has something to report.
 */
export const useProjectActivityStore = defineStore('projectActivity', {
  state: () => ({
    /** The project operation running now. */
    op: null as RunningOp | null,
    /** Saves the user asked for that are under way (queued ones included). */
    manualSaves: 0,
    /** Of those, the ones the user has to wait for (Save As, save before closing). */
    blockingSaves: 0,
    transfer: null as Transfer | null,
    /** Sounds are being copied into a new project folder. */
    copy: null as CopyProgress | null,
    /** A save has run long enough to be shown, see `SAVE_SHOWN_AFTER_MS`. */
    saveShown: false,
    /**
     * The dialog of a save the user waits for is up. Like every indicator it
     * comes late and stays a moment: closing the window with autosave on
     * saves in a few milliseconds, and a dialog for that would only flash.
     */
    saveDialog: false,
    /** An open has run long enough to be shown. */
    openShown: false,
    /** A save the user asked for ended a moment ago. */
    justSaved: false,
    /**
     * The board has unsaved changes worth showing. With autosave on, every
     * edit is unsaved for a fraction of a second; that is not shown.
     */
    unsavedShown: false,
    /** What the last save had to tell, until the user has read it. */
    notes: null as SaveNotes | null,
    /** The notes are not the ones of the save before: worth announcing. */
    notesFresh: false,
  }),

  getters: {
    /** A save runs and is worth showing: asked for, or long. */
    savingVisible(state): boolean {
      const saving = !!state.op && SAVES.includes(state.op.kind)
      return (saving && state.manualSaves > 0) || state.saveShown
    },

    /** Percent of the running save, or null while there is nothing to go by. */
    savePercent(state): number | null {
      return state.op && SAVES.includes(state.op.kind) && state.op.measured ? state.op.save.percent : null
    },

    /** The dialog that keeps the user from working, or null. */
    dialog(state): ProgressDialog | null {
      if (state.transfer) return { kind: 'transfer', ...state.transfer }
      const op = state.op
      if (state.copy && (state.saveDialog || state.openShown)) {
        const { done, total } = state.copy
        return { kind: 'copying', done, total, percent: total ? Math.round((done / total) * 100) : 0 }
      }
      if (state.saveDialog) {
        // Still up for a moment after the save has ended: then it is done.
        if (!op || !SAVES.includes(op.kind)) return { kind: 'saving', phase: 'finalizing', percent: 100 }
        return { kind: 'saving', phase: op.save.phase, percent: op.measured ? op.save.percent : null }
      }
      // An open that is still listed for a moment after it ended, while
      // something else runs already, has nothing left to say.
      if (state.openShown && (!op || LOADS.includes(op.kind))) {
        return { kind: 'opening', phase: op ? op.phase : 'finishing' }
      }
      return null
    },
  },

  actions: {
    _private(): Private {
      const key = toRaw(this)
      let own = privates.get(key)
      if (!own) {
        own = {
          saveHold: createHold(SAVE_SHOWN_AFTER_MS, SAVE_SHOWN_AT_LEAST_MS, (shown) => {
            this.saveShown = shown
            this.saveDialog = shown && this.blockingSaves > 0
          }),
          openHold: createHold(OPEN_SHOWN_AFTER_MS, OPEN_SHOWN_AT_LEAST_MS, (shown) => { this.openShown = shown }),
          savedTimer: null,
          unsavedTimer: null,
          readNotes: null,
          shelved: null,
        }
        privates.set(key, own)
      }
      return own
    },

    /** The session started an operation (`kind`) or ended one (null). */
    opChanged(kind: ProjectOpKind | null) {
      const { saveHold, openHold } = this._private()
      this.op = kind
        ? { kind, save: initialSaveProgress(), measured: false, phase: 'reading' }
        : null
      if (kind && SAVES.includes(kind)) {
        saveHold.start()
        // A save nobody waits for (the autosave that follows the one the
        // user waited for) does not keep the dialog up.
        if (this.blockingSaves === 0) this.saveDialog = false
      } else {
        saveHold.stop()
      }
      if (kind && LOADS.includes(kind)) {
        openHold.start()
      } else if (kind) {
        // Something else runs now. An open dialog still up for its last
        // moment goes for good, and does not come back when this has ended.
        openHold.dispose()
        this.openShown = false
      } else {
        openHold.stop()
      }
    },

    /**
     * Progress of a save, from the backend. Counts only for the save that
     * runs, and only when it is about the file that save writes: an event
     * that arrives late, after the next project was opened, belongs to
     * nothing on screen. `savingTo` is the path of the open project; a Save
     * As writes elsewhere and takes any path.
     */
    saveProgressed(event: SaveProgressEvent | null | undefined, savingTo: string | null) {
      const op = this.op
      if (!op || !event || !SAVES.includes(op.kind)) return
      if (op.kind === 'save' && event.path && savingTo && event.path !== savingTo) return
      op.save = applySaveProgress(op.save, event)
      op.measured = true
    },

    /** The open that runs got to its next step. Steps only go forward. */
    openProgressed(phase: unknown) {
      const op = this.op
      if (!op || !isOpenPhase(phase) || !LOADS.includes(op.kind)) return
      if (OPEN_PHASES.indexOf(phase) > OPEN_PHASES.indexOf(op.phase)) op.phase = phase
    },

    /**
     * A save went through.
     *
     * It says "saved" only for a save the user asked for: one is under way,
     * and this is a save operation of its own. The save that repairs a
     * project at the end of opening it is neither.
     */
    saved(report: CommitReport | null | undefined) {
      const own = this._private()
      const notes = notesFromReport(report)
      const key = sameNotes(notes)
      if (key === own.readNotes) {
        // Read already (or nothing to read): not raised after every save.
        this.notes = null
        this.notesFresh = false
      } else {
        this.notesFresh = key !== sameNotes(this.notes)
        this.notes = notes
        // What was read is over once a save has nothing to tell; if the
        // same trouble comes back later, it is news again.
        if (!notes) own.readNotes = null
      }
      const asked = this.manualSaves > 0 && !!this.op && SAVES.includes(this.op.kind)
      if (!asked) return
      if (own.savedTimer) clearTimeout(own.savedTimer)
      this.justSaved = true
      own.savedTimer = setTimeout(() => {
        own.savedTimer = null
        this.justSaved = false
      }, SAVED_SHOWN_MS)
    },

    /**
     * The board became unsaved or saved. `quiet`: an autosave is about to
     * take care of it, so it is only shown when that takes a while.
     */
    unsavedChanged(dirty: boolean, quiet: boolean) {
      const own = this._private()
      if (own.unsavedTimer) clearTimeout(own.unsavedTimer)
      own.unsavedTimer = null
      if (!dirty || !quiet) {
        this.unsavedShown = dirty
        return
      }
      if (this.unsavedShown) return
      own.unsavedTimer = setTimeout(() => {
        own.unsavedTimer = null
        this.unsavedShown = true
      }, UNSAVED_SHOWN_AFTER_MS)
    },

    /**
     * Runs a save the user asked for, so that it is shown from its first
     * moment. `blocking`: the user has to wait for it (it comes before
     * something that must not start earlier), so it gets the dialog.
     */
    async manualSave<T>(work: () => Promise<T>, opts: { blocking?: boolean } = {}): Promise<T> {
      this.manualSaves++
      if (opts.blocking) {
        this.blockingSaves++
        // A save that is on screen already is the one to wait for now.
        if (this.saveShown) this.saveDialog = true
      }
      try {
        return await work()
      } finally {
        this.manualSaves--
        if (opts.blocking) {
          this.blockingSaves--
          // Another save runs on already: nobody waits for that one.
          if (this.blockingSaves === 0 && this.op && SAVES.includes(this.op.kind)) this.saveDialog = false
        }
      }
    },

    copyProgressed(progress: CopyProgress | null) {
      this.copy = progress
    },

    beginTransfer(title: string, label: string) {
      this.transfer = { title, label, percent: 0 }
    },

    transferProgressed(percent: unknown) {
      const value = Number(percent)
      if (!this.transfer || !Number.isFinite(value)) return
      // Never backwards: events can arrive out of order.
      this.transfer.percent = Math.max(this.transfer.percent, Math.min(100, Math.max(0, Math.round(value))))
    },

    endTransfer() {
      this.transfer = null
    },

    /** The user has read what the last save had to tell. */
    clearNotes() {
      this._private().readNotes = sameNotes(this.notes)
      this.notes = null
      this.notesFresh = false
    },

    /**
     * Another project is open now (`session`, after `previous`): what the
     * last one's saves said is over.
     *
     * Unless it is the last one that is back: an import that fails puts the
     * project it replaced in place again, and with it what the user was
     * told about that project and has read.
     */
    projectChanged(session: number, previous: number) {
      const own = this._private()
      if (own.savedTimer) clearTimeout(own.savedTimer)
      own.savedTimer = null
      this.justSaved = false
      this.notesFresh = false
      const back = own.shelved?.session === session ? own.shelved : null
      own.shelved = back ? null : { session: previous, notes: this.notes, readNotes: own.readNotes }
      this.notes = back ? back.notes : null
      own.readNotes = back ? back.readNotes : null
    },
  },
})
