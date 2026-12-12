/**
 * What the UI gets to see of saves, opens and archive transfers.
 */
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommitReport } from '~/utils/db'
import { useProjectActivityStore } from './projectActivity'

const FILE = 'C:/boards/stream/project.sninja'
const report = (over: Partial<CommitReport> = {}): CommitReport => ({
  embeddedAudio: 0, embeddedBytes: 0, missingAudio: [], backupWritten: true, backup: 'written', ...over,
})
const TOO_LARGE = report({ oversizedAudio: ['huge.wav'] })

let activity: ReturnType<typeof useProjectActivityStore>

/** One save from start to end, the way the session and the store report it. */
function save(result: CommitReport = report(), kind: 'save' | 'saveAs' = 'save') {
  activity.opChanged(kind)
  activity.saved(result)
  activity.opChanged(null)
}

/** A promise and the function that settles it. */
function pending() {
  let finish!: () => void
  const promise = new Promise<void>((resolve) => { finish = resolve })
  return { promise, finish }
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  activity = useProjectActivityStore()
})
afterEach(() => { vi.useRealTimers() })

describe('a save in the background', () => {
  it('shows nothing when it takes 100 ms', () => {
    activity.opChanged('save')
    expect(activity.savingVisible).toBe(false)
    vi.advanceTimersByTime(100)
    activity.saved(report())
    activity.opChanged(null)
    vi.advanceTimersByTime(5_000)
    expect(activity.savingVisible).toBe(false)
    expect(activity.justSaved).toBe(false)
    expect(activity.dialog).toBeNull()
  })

  it('shows once it takes long, and then for a moment at least', () => {
    activity.opChanged('save')
    vi.advanceTimersByTime(400)
    expect(activity.savingVisible).toBe(true)
    vi.advanceTimersByTime(10)
    activity.saved(report())
    activity.opChanged(null)
    vi.advanceTimersByTime(589)
    expect(activity.savingVisible).toBe(true)
    vi.advanceTimersByTime(1)
    expect(activity.savingVisible).toBe(false)
    // Nobody asked for it, so nobody is told it is done.
    expect(activity.justSaved).toBe(false)
    expect(activity.dialog).toBeNull()
  })
})

describe('a save the user asked for', () => {
  it('shows from its first moment and says saved for two seconds', async () => {
    await activity.manualSave(async () => {
      activity.opChanged('save')
      expect(activity.savingVisible).toBe(true)
      // Not one the user has to wait for: the button shows it, no dialog.
      expect(activity.dialog).toBeNull()
      activity.saved(report())
      activity.opChanged(null)
    })
    expect(activity.savingVisible).toBe(false)
    expect(activity.justSaved).toBe(true)
    vi.advanceTimersByTime(1_999)
    expect(activity.justSaved).toBe(true)
    vi.advanceTimersByTime(1)
    expect(activity.justSaved).toBe(false)
  })

  it('counts while it waits behind another operation', async () => {
    const work = pending()
    const done = activity.manualSave(() => work.promise)
    // An open is running; the save has not started yet.
    activity.opChanged('open')
    expect(activity.savingVisible).toBe(false)
    activity.opChanged(null)
    activity.opChanged('save')
    expect(activity.savingVisible).toBe(true)
    work.finish()
    await done
    expect(activity.manualSaves).toBe(0)
  })

  it('is not taken for the save that repairs a project while it is opened', async () => {
    const work = pending()
    // Asked for while another project is still being opened.
    const done = activity.manualSave(() => work.promise)
    activity.opChanged('open')
    // The open writes back what it had to repair. Not the save asked for.
    activity.saved(report())
    expect(activity.justSaved).toBe(false)
    activity.opChanged(null)
    save()
    expect(activity.justSaved).toBe(true)
    work.finish()
    await done
  })

  it('is given back when it fails, and says nothing of being saved', async () => {
    await expect(activity.manualSave(async () => {
      activity.opChanged('save')
      activity.opChanged(null)
      throw new Error('disk full')
    }, { blocking: true })).rejects.toThrow('disk full')
    expect(activity.manualSaves).toBe(0)
    expect(activity.blockingSaves).toBe(0)
    expect(activity.justSaved).toBe(false)
  })
})

describe('the dialog of a save the user has to wait for', () => {
  it('does not come up when the save is over at once', async () => {
    await activity.manualSave(async () => {
      activity.opChanged('save')
      vi.advanceTimersByTime(30)
      expect(activity.dialog).toBeNull()
      activity.saved(report())
      activity.opChanged(null)
    }, { blocking: true })
    vi.advanceTimersByTime(5_000)
    expect(activity.dialog).toBeNull()
  })

  it('comes up once the save takes long, and stays its moment', async () => {
    const work = pending()
    const done = activity.manualSave(() => work.promise, { blocking: true })
    activity.opChanged('saveAs')
    // The status button shows it at once; the dialog holds back.
    expect(activity.savingVisible).toBe(true)
    expect(activity.dialog).toBeNull()
    vi.advanceTimersByTime(400)
    expect(activity.dialog).toEqual({ kind: 'saving', phase: 'preparing', percent: null })
    // A Save As writes to another file than the one that is open.
    activity.saveProgressed({ path: 'D:/copy.sninja', phase: 'audio', percent: 40 }, FILE)
    expect(activity.dialog).toEqual({ kind: 'saving', phase: 'audio', percent: 40 })
    vi.advanceTimersByTime(20)
    activity.opChanged(null)
    work.finish()
    await done
    // It came up 20 ms ago: it stays its moment, and says the save is done.
    expect(activity.dialog).toEqual({ kind: 'saving', phase: 'finalizing', percent: 100 })
    vi.advanceTimersByTime(580)
    expect(activity.dialog).toBeNull()
  })

  it('takes over a save that is on screen already', async () => {
    // An autosave that has been running for a while.
    activity.opChanged('save')
    vi.advanceTimersByTime(500)
    expect(activity.dialog).toBeNull()
    const work = pending()
    const done = activity.manualSave(() => work.promise, { blocking: true })
    expect(activity.dialog).toMatchObject({ kind: 'saving' })
    activity.opChanged(null)
    work.finish()
    await done
    vi.advanceTimersByTime(600)
    expect(activity.dialog).toBeNull()
  })

  it('is not kept up by the autosave that follows', async () => {
    const work = pending()
    const done = activity.manualSave(() => work.promise, { blocking: true })
    activity.opChanged('save')
    vi.advanceTimersByTime(1_000)
    expect(activity.dialog).toMatchObject({ kind: 'saving' })
    // The save waited for ends; an edit made meanwhile is saved right after.
    activity.opChanged(null)
    work.finish()
    await done
    activity.opChanged('save')
    expect(activity.dialog).toBeNull()
    vi.advanceTimersByTime(3_000)
    expect(activity.dialog).toBeNull()
    // Still a save that runs for long: the button shows it.
    expect(activity.savingVisible).toBe(true)
  })

  it('is not kept up when that autosave starts before the wait is over', async () => {
    const work = pending()
    const done = activity.manualSave(() => work.promise, { blocking: true })
    activity.opChanged('save')
    vi.advanceTimersByTime(1_000)
    activity.opChanged(null)
    // The follow-up starts before the caller of the first save is answered.
    activity.opChanged('save')
    expect(activity.dialog).toMatchObject({ kind: 'saving' })
    work.finish()
    await done
    expect(activity.dialog).toBeNull()
  })
})

describe('progress of a save', () => {
  it('never goes backwards', () => {
    activity.opChanged('save')
    expect(activity.savePercent).toBeNull()
    activity.saveProgressed({ path: FILE, phase: 'board', percent: 30 }, FILE)
    activity.saveProgressed({ path: FILE, phase: 'audio', percent: 55 }, FILE)
    // Late and out of order.
    activity.saveProgressed({ path: FILE, phase: 'board', percent: 20 }, FILE)
    expect(activity.savePercent).toBe(55)
    expect(activity.op?.save.phase).toBe('audio')
  })

  it('ignores what is not about the save that runs', () => {
    // No save runs.
    activity.saveProgressed({ path: FILE, phase: 'audio', percent: 50 }, FILE)
    expect(activity.op).toBeNull()
    // An open runs.
    activity.opChanged('open')
    activity.saveProgressed({ path: FILE, phase: 'audio', percent: 50 }, FILE)
    expect(activity.savePercent).toBeNull()
    activity.opChanged(null)
    // A save runs, and a late event of the project open before arrives.
    activity.opChanged('save')
    activity.saveProgressed({ path: 'C:/boards/other/project.sninja', phase: 'finalizing', percent: 99 }, FILE)
    expect(activity.savePercent).toBeNull()
    activity.saveProgressed(null, FILE)
    expect(activity.savePercent).toBeNull()
  })

  it('starts from nothing with every save', () => {
    activity.opChanged('save')
    activity.saveProgressed({ path: FILE, phase: 'finalizing', percent: 100 }, FILE)
    activity.opChanged(null)
    activity.opChanged('save')
    expect(activity.savePercent).toBeNull()
    expect(activity.op?.save.phase).toBe('preparing')
  })
})

describe('opening a project', () => {
  it('shows nothing when it is quick', () => {
    activity.opChanged('open')
    vi.advanceTimersByTime(100)
    activity.opChanged(null)
    vi.advanceTimersByTime(5_000)
    expect(activity.dialog).toBeNull()
  })

  it('shows its dialog once it takes long, with the step it is at', () => {
    activity.opChanged('open')
    vi.advanceTimersByTime(150)
    expect(activity.dialog).toEqual({ kind: 'opening', phase: 'reading' })
    activity.openProgressed('unpacking')
    expect(activity.dialog).toEqual({ kind: 'opening', phase: 'unpacking' })
    // Steps go forward only, and only the known ones count.
    activity.openProgressed('locating')
    activity.openProgressed('audio')
    expect(activity.dialog).toEqual({ kind: 'opening', phase: 'unpacking' })
    activity.opChanged(null)
    expect(activity.dialog).toEqual({ kind: 'opening', phase: 'finishing' })
    vi.advanceTimersByTime(300)
    expect(activity.dialog).toBeNull()
  })

  it('gives way to whatever runs next, and does not come back after it', () => {
    activity.opChanged('open')
    vi.advanceTimersByTime(200)
    activity.opChanged(null)
    // Its moment is not over, but a save has started: nothing is opening.
    activity.opChanged('save')
    expect(activity.dialog).toBeNull()
    vi.advanceTimersByTime(50)
    activity.opChanged(null)
    expect(activity.dialog).toBeNull()
    // The next open starts from nothing.
    activity.opChanged('open')
    vi.advanceTimersByTime(149)
    expect(activity.dialog).toBeNull()
    vi.advanceTimersByTime(1)
    expect(activity.dialog).toMatchObject({ kind: 'opening' })
  })

  it('does not call an import or a restored backup an open', () => {
    for (const kind of ['import', 'restore', 'discard', 'media'] as const) {
      activity.opChanged(kind)
      vi.advanceTimersByTime(5_000)
      expect(activity.dialog, kind).toBeNull()
      activity.opChanged(null)
    }
  })

  it('does not take a save for an open', () => {
    activity.opChanged('save')
    activity.openProgressed('unpacking')
    vi.advanceTimersByTime(5_000)
    expect(activity.dialog).toBeNull()
  })
})

describe('unsaved changes', () => {
  it('show at once when nothing is going to save them', () => {
    activity.unsavedChanged(true, false)
    expect(activity.unsavedShown).toBe(true)
    activity.unsavedChanged(false, false)
    expect(activity.unsavedShown).toBe(false)
  })

  it('do not show for the moment an autosave needs', () => {
    for (let edit = 0; edit < 5; edit++) {
      activity.unsavedChanged(true, true)
      vi.advanceTimersByTime(300)
      expect(activity.unsavedShown).toBe(false)
      activity.unsavedChanged(false, true)
    }
    vi.advanceTimersByTime(10_000)
    expect(activity.unsavedShown).toBe(false)
  })

  it('show when the autosave is a while in coming', () => {
    activity.unsavedChanged(true, true)
    vi.advanceTimersByTime(1_499)
    expect(activity.unsavedShown).toBe(false)
    vi.advanceTimersByTime(1)
    expect(activity.unsavedShown).toBe(true)
    activity.unsavedChanged(false, true)
    expect(activity.unsavedShown).toBe(false)
  })

  it('show at once when the autosave stops being an answer', () => {
    activity.unsavedChanged(true, true)
    vi.advanceTimersByTime(100)
    // The save failed, or the file was changed elsewhere.
    activity.unsavedChanged(true, false)
    expect(activity.unsavedShown).toBe(true)
    // Shown stays shown when autosave takes over again.
    activity.unsavedChanged(true, true)
    expect(activity.unsavedShown).toBe(true)
  })
})

describe('what a save had to tell', () => {
  it('stays until it was read', () => {
    save(report({ backup: 'failed', backupWritten: false, backupError: 'disk full' }))
    expect(activity.notes).toEqual({ backupError: 'disk full', oversized: [] })
    expect(activity.notesFresh).toBe(true)
    activity.clearNotes()
    expect(activity.notes).toBeNull()
  })

  it('is not raised again by every save that says the same', () => {
    save(TOO_LARGE)
    expect(activity.notesFresh).toBe(true)
    // The autosave after the next edit: still there, but no news.
    save(TOO_LARGE)
    expect(activity.notes?.oversized).toEqual(['huge.wav'])
    expect(activity.notesFresh).toBe(false)
    activity.clearNotes()
    save(TOO_LARGE)
    save(TOO_LARGE)
    expect(activity.notes).toBeNull()
  })

  it('is raised again when it says something else', () => {
    save(TOO_LARGE)
    activity.clearNotes()
    save(report({ oversizedAudio: ['huge.wav', 'huger.wav'] }))
    expect(activity.notes?.oversized).toEqual(['huge.wav', 'huger.wav'])
    expect(activity.notesFresh).toBe(true)
  })

  it('is news again when the trouble went away and came back', () => {
    save(TOO_LARGE)
    activity.clearNotes()
    save(report())
    expect(activity.notes).toBeNull()
    save(TOO_LARGE)
    expect(activity.notes?.oversized).toEqual(['huge.wav'])
    expect(activity.notesFresh).toBe(true)
  })

  it('does not follow the user into another project', async () => {
    await activity.manualSave(async () => save(TOO_LARGE))
    expect(activity.justSaved).toBe(true)
    activity.clearNotes()
    activity.projectChanged(2, 1)
    expect(activity.notes).toBeNull()
    expect(activity.justSaved).toBe(false)
    // What was read in the old project says nothing about this one.
    save(TOO_LARGE)
    expect(activity.notes?.oversized).toEqual(['huge.wav'])
    // The timer of the old project's "saved" is gone with it.
    await activity.manualSave(async () => save())
    vi.advanceTimersByTime(1_999)
    expect(activity.justSaved).toBe(true)
  })
})

describe('a project that is put back after an import failed', () => {
  it('has what the user was told about it, and what they read', () => {
    save(TOO_LARGE)
    activity.clearNotes()
    save(report({ backup: 'failed', backupWritten: false, backupError: 'disk full' }))
    // The import takes over, fails, and the project from before is back.
    activity.projectChanged(2, 1)
    expect(activity.notes).toBeNull()
    activity.projectChanged(1, 2)
    expect(activity.notes).toEqual({ backupError: 'disk full', oversized: [] })
    activity.clearNotes()
    save(report({ backup: 'failed', backupWritten: false, backupError: 'disk full' }))
    expect(activity.notes).toBeNull()
  })

  it('is not mistaken for a project opened after the next one', () => {
    save(TOO_LARGE)
    activity.projectChanged(2, 1)
    activity.projectChanged(3, 2)
    // Session 1 is two projects back: nothing of it is kept.
    activity.projectChanged(1, 3)
    expect(activity.notes).toBeNull()
  })
})

describe('an archive being written or read', () => {
  it('has the dialog for as long as it runs', () => {
    activity.beginTransfer('Export', 'Packing…')
    expect(activity.dialog).toEqual({ kind: 'transfer', title: 'Export', label: 'Packing…', percent: 0 })
    activity.transferProgressed(40)
    activity.transferProgressed('12')
    activity.transferProgressed('nonsense')
    expect(activity.dialog).toMatchObject({ percent: 40 })
    activity.transferProgressed(250)
    expect(activity.dialog).toMatchObject({ percent: 100 })
    activity.endTransfer()
    expect(activity.dialog).toBeNull()
    // Nothing to move forward any more.
    activity.transferProgressed(50)
    expect(activity.transfer).toBeNull()
  })
})

describe('the store behind more than one proxy', () => {
  // In the running app an action's `this` was not the same object on every
  // call. Each call then got timers of its own, and the end of an open could
  // not cancel the timer its start had set: "Opening project" stayed up.
  it('ends an open that was started through another proxy', () => {
    const other = new Proxy(activity, {})
    activity.opChanged('open')
    activity.opChanged.call(other, null)
    vi.advanceTimersByTime(2000)
    expect(activity.openShown).toBe(false)
    expect(activity.dialog).toBeNull()
  })

  it('ends a save that was started through another proxy', () => {
    const other = new Proxy(activity, {})
    activity.opChanged('save')
    vi.advanceTimersByTime(500)
    activity.opChanged.call(other, null)
    vi.advanceTimersByTime(2000)
    expect(activity.saveShown).toBe(false)
  })
})
