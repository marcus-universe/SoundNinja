/**
 * The connection between the project store, the project session and what
 * the activity store shows. The session is the real one; the project store
 * is stood in for by its fields, which is all this module reads.
 */
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import type { CommitReport } from '~/utils/db'

const fake = vi.hoisted(() => ({
  json: null as unknown as {
    currentProjectPath: string | null
    dirty: boolean
    autosave: boolean
    saveConflict: boolean
    saveError: string | null
    lastSaveReport: unknown
    savesDone: number
    _sessionId: number
  },
  setTitle: vi.fn(async (_title: string) => {}),
  handlers: new Map<string, (event: { payload: unknown }) => void>(),
  unlisten: vi.fn(),
}))

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (name: string, handler: (event: { payload: unknown }) => void) => {
    fake.handlers.set(name, handler)
    return fake.unlisten
  }),
}))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ setTitle: fake.setTitle }) }))
vi.mock('~/stores/jsonHandeling', () => ({ useJsonHandelingStore: () => fake.json }))

import { useProjectActivityStore } from '~/stores/projectActivity'
import { runProjectOp, whenProjectOpsIdle } from '~/utils/projectSession'
import { startProjectActivity } from './projectActivity'

const FILE = 'C:/boards/stream/project.sninja'
const report = (over: Partial<CommitReport> = {}): CommitReport => ({
  embeddedAudio: 0, embeddedBytes: 0, missingAudio: [], backupWritten: true, backup: 'written', ...over,
})

let activity: ReturnType<typeof useProjectActivityStore>
let stop: () => void

/** A save as the project store does it: through the session, counted when it went through. */
function saveThroughSession(result: CommitReport = report()) {
  return runProjectOp('save', async () => {
    fake.json.lastSaveReport = result
    fake.json.savesDone++
    fake.json.dirty = false
  })
}

const lastTitle = () => fake.setTitle.mock.calls.at(-1)?.[0]

beforeEach(async () => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  fake.setTitle.mockClear()
  fake.unlisten.mockClear()
  fake.handlers.clear()
  fake.json = reactive({
    currentProjectPath: FILE,
    dirty: false,
    autosave: true,
    saveConflict: false,
    saveError: null,
    lastSaveReport: null,
    savesDone: 0,
    _sessionId: 1,
  })
  activity = useProjectActivityStore()
  stop = startProjectActivity()
  // The listener for progress events is in place after a tick.
  await Promise.resolve()
})

afterEach(async () => {
  stop()
  await whenProjectOpsIdle()
  vi.useRealTimers()
})

describe('saves', () => {
  it('say saved when the user asked for them', async () => {
    await activity.manualSave(() => saveThroughSession())
    expect(activity.justSaved).toBe(true)
    expect(activity.op).toBeNull()
  })

  it('say nothing when they ran by themselves', async () => {
    await saveThroughSession()
    expect(activity.justSaved).toBe(false)
  })

  it('hand on what they had to tell', async () => {
    await saveThroughSession(report({ oversizedAudio: ['huge.wav'] }))
    expect(activity.notes).toEqual({ backupError: null, oversized: ['huge.wav'] })
  })

  it('are not taken for a report that is merely put back', async () => {
    await saveThroughSession(report({ oversizedAudio: ['huge.wav'] }))
    activity.clearNotes()
    // A failed import restores what the store held before: no save happened.
    await activity.manualSave(async () => {
      fake.json.lastSaveReport = null
      fake.json.lastSaveReport = report({ backup: 'failed', backupError: 'old news' })
    })
    expect(activity.notes).toBeNull()
    expect(activity.justSaved).toBe(false)
  })

  it('count progress for the open project only', async () => {
    const progress = fake.handlers.get('project_save_progress')!
    let seen: Array<number | null> = []
    await runProjectOp('save', async () => {
      progress({ payload: { path: 'C:/boards/other/project.sninja', phase: 'audio', percent: 90 } })
      seen.push(activity.savePercent)
      progress({ payload: { path: FILE, phase: 'audio', percent: 35 } })
      seen.push(activity.savePercent)
    })
    expect(seen).toEqual([null, 35])
    seen = []
  })
})

describe('the project that is open', () => {
  it('starts without what the last one\'s saves said, also when it is the same file again', async () => {
    await activity.manualSave(() => saveThroughSession(report({ oversizedAudio: ['huge.wav'] })))
    expect(activity.justSaved).toBe(true)
    // Reloaded from disk: same path, new session.
    fake.json._sessionId++
    expect(activity.notes).toBeNull()
    expect(activity.justSaved).toBe(false)
  })

  it('is known to be opening when the listening starts in the middle of it', async () => {
    stop()
    let finish!: () => void
    const open = runProjectOp('open', () => new Promise<void>((resolve) => { finish = resolve }))
    await Promise.resolve()
    stop = startProjectActivity()
    expect(activity.op?.kind).toBe('open')
    vi.advanceTimersByTime(150)
    expect(activity.dialog).toMatchObject({ kind: 'opening' })
    finish()
    await open
    expect(activity.op).toBeNull()
  })
})

describe('the title of the window', () => {
  it('names the project', async () => {
    await nextTick()
    expect(lastTitle()).toBe('stream – Sound Ninja')
    fake.json.currentProjectPath = null
    await nextTick()
    expect(lastTitle()).toBe('Sound Ninja')
  })

  it('does not blink with every edit that autosave takes care of', async () => {
    await nextTick()
    fake.setTitle.mockClear()
    for (let edit = 0; edit < 3; edit++) {
      fake.json.dirty = true
      await nextTick()
      vi.advanceTimersByTime(250)
      await saveThroughSession()
      await nextTick()
    }
    expect(fake.setTitle).not.toHaveBeenCalled()
    expect(activity.unsavedShown).toBe(false)
  })

  it('marks changes that stay unsaved', async () => {
    fake.json.autosave = false
    fake.json.dirty = true
    await nextTick()
    expect(lastTitle()).toBe('stream • – Sound Ninja')
    fake.json.dirty = false
    await nextTick()
    expect(lastTitle()).toBe('stream – Sound Ninja')
  })

  it('marks changes at once when the autosave failed', async () => {
    fake.json.dirty = true
    await nextTick()
    expect(activity.unsavedShown).toBe(false)
    fake.json.saveError = 'disk full'
    expect(activity.unsavedShown).toBe(true)
    await nextTick()
    expect(lastTitle()).toBe('stream • – Sound Ninja')
  })
})

describe('stopping', () => {
  it('ends every reaction', async () => {
    stop()
    expect(fake.unlisten).toHaveBeenCalledTimes(1)
    await activity.manualSave(() => saveThroughSession(report({ oversizedAudio: ['huge.wav'] })))
    expect(activity.notes).toBeNull()
    expect(activity.justSaved).toBe(false)
    fake.json.autosave = false
    fake.json.dirty = true
    expect(activity.unsavedShown).toBe(false)
  })
})
