/**
 * The rules about what the app shows of a project's state, and when.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommitReport } from '~/utils/db'
import {
  createHold,
  isOpenPhase,
  notesFromReport,
  projectWindowTitle,
  statusBadge,
  type StatusInput,
} from './projectStatus'

const quiet: StatusInput = {
  saving: false, conflict: false, error: false, warning: false, justSaved: false, dirty: false,
}

describe('the one state the status button shows', () => {
  it('is idle when nothing is going on', () => {
    expect(statusBadge(quiet)).toBe('idle')
  })

  it('marks unsaved changes', () => {
    expect(statusBadge({ ...quiet, dirty: true })).toBe('unsaved')
  })

  it('shows a running save before the trouble it may be the answer to', () => {
    expect(statusBadge({ ...quiet, saving: true, error: true, conflict: true, dirty: true })).toBe('saving')
  })

  it('puts a decision before another try, and both before a note', () => {
    expect(statusBadge({ ...quiet, conflict: true, error: true, warning: true })).toBe('conflict')
    expect(statusBadge({ ...quiet, error: true, warning: true, dirty: true })).toBe('error')
    expect(statusBadge({ ...quiet, warning: true, justSaved: true })).toBe('warning')
  })

  it('does not let a note about the last save hide changes made since', () => {
    expect(statusBadge({ ...quiet, warning: true, dirty: true })).toBe('unsaved')
    expect(statusBadge({ ...quiet, warning: true })).toBe('warning')
  })

  it('says saved only while there is nothing more pressing', () => {
    expect(statusBadge({ ...quiet, justSaved: true })).toBe('saved')
    expect(statusBadge({ ...quiet, justSaved: true, dirty: true })).toBe('unsaved')
  })
})

describe('what a save that went through still has to tell', () => {
  const report = (over: Partial<CommitReport>): CommitReport => ({
    embeddedAudio: 0, embeddedBytes: 0, missingAudio: [], backupWritten: false, ...over,
  })

  it('is nothing for an ordinary save', () => {
    expect(notesFromReport(null)).toBeNull()
    expect(notesFromReport(report({ backupWritten: true, backup: 'written' }))).toBeNull()
    expect(notesFromReport(report({ backup: 'notRequested' }))).toBeNull()
    // No backup of a file that was not there, or is too large to copy: no failure.
    expect(notesFromReport(report({ backup: 'skippedNew' }))).toBeNull()
    expect(notesFromReport(report({ backup: 'skippedLarge' }))).toBeNull()
  })

  it('is the reason a backup failed', () => {
    expect(notesFromReport(report({ backup: 'failed', backupError: 'disk full' })))
      .toEqual({ backupError: 'disk full', oversized: [] })
    // An older backend names no outcome, only the error.
    expect(notesFromReport(report({ backupError: 'denied' })))
      .toEqual({ backupError: 'denied', oversized: [] })
    // Failed without a reason is still a failure.
    expect(notesFromReport(report({ backup: 'failed' })))
      .toEqual({ backupError: '', oversized: [] })
  })

  it('is the sounds that were too large to store', () => {
    expect(notesFromReport(report({ backupWritten: true, oversizedAudio: ['a.wav', 'b.wav'] })))
      .toEqual({ backupError: null, oversized: ['a.wav', 'b.wav'] })
  })

  it('reads the same whatever order the board is in', () => {
    expect(notesFromReport(report({ oversizedAudio: ['b.wav', 'a.wav'] })))
      .toEqual(notesFromReport(report({ oversizedAudio: ['a.wav', 'b.wav'] })))
  })

  it('leaves missing sounds to the dialog of the save the user asked for', () => {
    expect(notesFromReport(report({ missingAudio: ['gone.wav'] }))).toBeNull()
  })
})

describe('the title of the main window', () => {
  it('names the project and marks unsaved changes', () => {
    expect(projectWindowTitle('Stream', false)).toBe('Stream – Sound Ninja')
    expect(projectWindowTitle('Stream', true)).toBe('Stream • – Sound Ninja')
  })

  it('is the name of the app when no project is open', () => {
    expect(projectWindowTitle(null, true)).toBe('Sound Ninja')
    expect(projectWindowTitle('  ', false)).toBe('Sound Ninja')
  })
})

describe('the steps of opening a project', () => {
  it('knows its own names only', () => {
    expect(isOpenPhase('unpacking')).toBe(true)
    expect(isOpenPhase('audio')).toBe(false)
    expect(isOpenPhase(undefined)).toBe(false)
  })
})

describe('holding back short work', () => {
  let shown: boolean[]
  let hold: ReturnType<typeof createHold>

  beforeEach(() => {
    vi.useFakeTimers()
    shown = []
    hold = createHold(400, 600, (value) => { shown.push(value) })
  })
  afterEach(() => { vi.useRealTimers() })

  it('shows nothing for work that ends in time', () => {
    hold.start()
    vi.advanceTimersByTime(100)
    hold.stop()
    vi.advanceTimersByTime(5_000)
    expect(shown).toEqual([])
  })

  it('shows work that takes longer, from then until it ends', () => {
    hold.start()
    vi.advanceTimersByTime(399)
    expect(shown).toEqual([])
    vi.advanceTimersByTime(1)
    expect(shown).toEqual([true])
    vi.advanceTimersByTime(3_000)
    hold.stop()
    vi.advanceTimersByTime(0)
    expect(shown).toEqual([true, false])
  })

  it('keeps what it showed for a moment, so it does not blink', () => {
    hold.start()
    vi.advanceTimersByTime(400)
    // Ends 50 ms after it appeared.
    vi.advanceTimersByTime(50)
    hold.stop()
    vi.advanceTimersByTime(549)
    expect(shown).toEqual([true])
    vi.advanceTimersByTime(1)
    expect(shown).toEqual([true, false])
  })

  it('stays up when the next piece of work starts while it is still shown', () => {
    hold.start()
    vi.advanceTimersByTime(400)
    hold.stop()
    vi.advanceTimersByTime(100)
    // The follow-up save: no gap, no second delay.
    hold.start()
    vi.advanceTimersByTime(2_000)
    expect(shown).toEqual([true])
    hold.stop()
    vi.advanceTimersByTime(0)
    expect(shown).toEqual([true, false])
  })

  it('counts each piece of work from its own start', () => {
    hold.start()
    vi.advanceTimersByTime(300)
    hold.stop()
    // Two short saves in a row are still two short saves.
    hold.start()
    vi.advanceTimersByTime(300)
    hold.stop()
    vi.advanceTimersByTime(5_000)
    expect(shown).toEqual([])
  })

  it('takes a second start or stop for what it is: nothing new', () => {
    hold.start()
    vi.advanceTimersByTime(200)
    hold.start()
    vi.advanceTimersByTime(200)
    expect(shown).toEqual([true])
    hold.stop()
    hold.stop()
    vi.advanceTimersByTime(600)
    expect(shown).toEqual([true, false])
  })

  it('shows nothing any more once disposed', () => {
    hold.start()
    hold.dispose()
    vi.advanceTimersByTime(5_000)
    expect(shown).toEqual([])
  })
})
