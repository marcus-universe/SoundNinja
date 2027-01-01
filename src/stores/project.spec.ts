import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { invoke } from '@tauri-apps/api/core'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async () => false),
  convertFileSrc: (p: string) => p,
}))

vi.mock('@tauri-apps/api/app', () => ({ getVersion: vi.fn(async () => '9.9.9') }))

/** The handle a save writes through; `execute` records the statements. */
const tx = vi.hoisted(() => ({ execute: vi.fn(async (_sql: string) => {}) }))

vi.mock('~/utils/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/utils/db')>()
  return {
    ...actual,
    upsertGifBlob: vi.fn(async () => {}),
    projectFileExists: vi.fn(async () => true),
    copyProject: vi.fn(async () => {}),
    forgetProject: vi.fn(),
    adoptLoadedProject: vi.fn(),
    expectNewProject: vi.fn(),
    extractProjectMedia: vi.fn(async () => []),
    readProject: vi.fn(async (_path: string, fn: (d: unknown) => Promise<unknown>) => fn(tx)),
    commitProject: vi.fn(async (_path: string, fn: (d: unknown) => Promise<unknown>) => ({
      value: await fn(tx),
      report: null,
    })),
    withProjectDb: vi.fn(async (_path: string, fn: (d: unknown) => Promise<unknown>) => fn(tx)),
    saveConfig: vi.fn(async () => {}),
    saveMeta: vi.fn(async () => {}),
    saveHistory: vi.fn(async () => new Map()),
    saveSnapshot: vi.fn(async () => {}),
    loadLatestSnapshot: vi.fn(async () => null),
    gcOrphanGifs: vi.fn(async () => {}),
    loadProject: vi.fn(),
  }
})

import {
  adoptLoadedProject, commitProject, copyProject, emptyConfig, expectNewProject,
  extractProjectMedia, forgetProject, loadLatestSnapshot, loadProject, projectFileExists,
  saveConfig, saveHistory, saveSnapshot, upsertGifBlob,
  type LoadedProject, type ProjectConfig, type SoundFile,
} from '~/utils/db'
import { isEditedDuringOpen, useProjectStore } from '~/stores/project'
import { osName } from '~/utils/osName'
import { cancelCopy, isCopyCancelled, onCopyProgress, whenProjectOpsIdle } from '~/utils/projectSession'

function sound(path: string, extra: Partial<SoundFile> = {}): SoundFile {
  return {
    name: path,
    id: 'aaaaaaaa',
    volume: 1,
    tabs: ['All'],
    active: false,
    index: 0,
    tabIndexes: {},
    tagIds: [],
    fileSize: 8,
    addedAt: 1,
    ...extra,
    path,
  }
}

/** A project as `loadProject` returns it: current format, already stamped. */
function loaded(config: ProjectConfig = emptyConfig(), extra: Partial<LoadedProject> = {}): LoadedProject {
  config.settings.perSoundVolumeV1 = true
  return {
    config,
    formatVersion: 2,
    marker: config.files.length,
    meta: { projectId: 'pid', embedAudio: false, embedGifs: true, saveOptionsSet: true, folderSync: false },
    history: { undo: [], redo: [], sizes: new Map() },
    isNew: false,
    stamp: { size: 4096, mtimeMs: 1, changeCounter: 1, saveId: 1 },
    ...extra,
  }
}

/** A promise settled from outside, to hold an operation open mid-way. */
function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

/** Board handed to `saveConfig` by the n-th save (0-based), -1 for the last. */
function savedBoard(n = -1): ProjectConfig {
  return vi.mocked(saveConfig).mock.calls.at(n)![1]
}

const everythingExists = async (cmd: string, args?: unknown) =>
  cmd === 'paths_exist_abs' ? (args as { paths: string[] }).paths.map(() => true) : false

/**
 * Makes the next save stop inside its commit. `started` resolves once the
 * save has handed over everything it writes; `finish` / `fail` end it.
 */
function holdNextCommit() {
  const started = deferred()
  const gate = deferred()
  vi.mocked(commitProject).mockImplementationOnce(async (_path, fn) => {
    const value = await fn(tx as never)
    started.resolve()
    await gate.promise
    return { value, report: null }
  })
  return { started: started.promise, finish: () => gate.resolve(), fail: (e: unknown) => gate.reject(e) }
}

const conflict = () => new Error('PROJECT_CHANGED: the project file was changed by another program')

function boot() {
  const store = useProjectStore()
  store.setCurrentProjectPath('C:/board/project.sninja')
  return store
}

async function flushPersist(store: { persistNow: () => Promise<unknown> }, ms = 200) {
  const spy = vi.spyOn(store, 'persistNow')
  await vi.advanceTimersByTimeAsync(ms)
  await Promise.all(spy.mock.results.map((r) => r.value))
  spy.mockRestore()
}

const allowEmpty = expect.objectContaining({ allowEmpty: true })

function reset() {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  // A debounced save scheduled by the previous test must not fire in this one.
  vi.clearAllTimers()
  vi.clearAllMocks()
  vi.mocked(invoke).mockImplementation(async () => false)
  vi.mocked(loadProject).mockImplementation(async () => loaded())
  vi.mocked(loadLatestSnapshot).mockResolvedValue(null)
  vi.mocked(extractProjectMedia).mockResolvedValue([])
  vi.mocked(projectFileExists).mockResolvedValue(true)
}

describe('project store persistence', () => {
  beforeEach(reset)

  it('saves deleting the last sound as an intentional empty board', async () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav')]
    store.removeSoundsMany(['/a.wav'])
    await flushPersist(store)
    expect(store.configFile.files).toHaveLength(0)
    expect(saveConfig).toHaveBeenCalledWith(expect.anything(), expect.anything(), allowEmpty)
  })

  it('saves a bulk delete of every sound as an intentional empty board', async () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav'), sound('/b.wav', { id: 'bbbbbbbb', index: 1 })]
    store.removeSoundsMany(['/a.wav', '/b.wav'])
    await flushPersist(store)
    expect(store.configFile.files).toHaveLength(0)
    expect(saveConfig).toHaveBeenCalledWith(expect.anything(), expect.anything(), allowEmpty)
  })

  it('saves resetAll as an intentional empty board', async () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav')]
    store.resetAll()
    await flushPersist(store)
    expect(store.configFile.files).toHaveLength(0)
    expect(saveConfig).toHaveBeenCalledWith(expect.anything(), expect.anything(), allowEmpty)
  })

  it('saves undo back to an empty board', async () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    store.undoStack.push(emptyConfig())
    store.undo()
    await flushPersist(store)
    expect(store.configFile.files).toHaveLength(0)
    expect(saveConfig).toHaveBeenCalledWith(expect.anything(), expect.anything(), allowEmpty)
  })

  it('saves an imported empty project', async () => {
    const store = boot()
    await store.importConfig(emptyConfig(), 'C:/board/imported.sninja')
    expect(store.configFile.files).toHaveLength(0)
    expect(saveConfig).toHaveBeenCalledWith(expect.anything(), expect.anything(), allowEmpty)
  })

  it('never passes allowEmpty for a board that still has sounds', async () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav'), sound('/b.wav', { id: 'bbbbbbbb', index: 1 })]
    store.removeSoundsMany(['/a.wav'])
    await flushPersist(store)
    const opts = vi.mocked(saveConfig).mock.calls[0]?.[2]
    expect(opts?.allowEmpty).toBeUndefined()
    expect(opts?.appVersion).toBe('9.9.9')
  })

  it('writes board, options and history in one commit and backs up once per session', async () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    store.renameSound(0, 'B')
    await flushPersist(store)
    store.renameSound(0, 'C')
    await flushPersist(store)
    const calls = vi.mocked(commitProject).mock.calls
    expect(calls).toHaveLength(2)
    expect(saveHistory).toHaveBeenCalledTimes(2)
    expect(calls[0]?.[2]).toMatchObject({ backup: true, embedAudio: false, embedGifs: true })
    expect(calls[1]?.[2]).toMatchObject({ backup: false })
  })

  it('keeps the project unsaved and reports the error when a background save fails', async () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    vi.mocked(commitProject).mockRejectedValueOnce(new Error('disk full'))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    store.renameSound(0, 'B')
    await vi.advanceTimersByTimeAsync(200)
    await vi.waitFor(() => expect(store.saveError).toBe('disk full'))
    quiet.mockRestore()
    expect(store.dirty).toBe(true)
    expect(store.saving).toBe(false)
    await store.persistNow()
    expect(store.dirty).toBe(false)
    expect(store.saveError).toBeNull()
  })

  // What the status display goes by: a count that moves once per save that
  // is on disk, and never for one that failed.
  it('counts the saves that went through', async () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    const before = store.savesDone
    store.renameSound(0, 'B')
    await flushPersist(store)
    expect(store.savesDone).toBe(before + 1)

    vi.mocked(commitProject).mockRejectedValueOnce(new Error('disk full'))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    store.renameSound(0, 'C')
    await expect(store.persistNow()).rejects.toThrow('disk full')
    quiet.mockRestore()
    expect(store.savesDone).toBe(before + 1)

    await store.persistNow()
    expect(store.savesDone).toBe(before + 2)
  })
})

describe('project store opening a project', () => {
  beforeEach(reset)

  it('does not restore or rewrite a finished empty project', async () => {
    const store = boot()
    vi.mocked(loadProject).mockResolvedValue(loaded(emptyConfig(), { marker: 0 }))
    await store.openProject('C:/board/empty.sninja')
    expect(store.configFile.files).toHaveLength(0)
    expect(invoke).not.toHaveBeenCalled()
    expect(commitProject).not.toHaveBeenCalled()
    expect(store.dirty).toBe(false)
  })

  it('checks the backup when an empty project has no soundCount marker', async () => {
    const store = boot()
    vi.mocked(loadProject).mockResolvedValue(loaded(emptyConfig(), { marker: null }))
    await store.openProject('C:/board/empty.sninja')
    expect(invoke).toHaveBeenCalledWith('path_exists_abs', { path: 'C:/board/empty.sninja.bak' })
  })

  it('recovers a lost board from the snapshot stored inside the file', async () => {
    const store = boot()
    const snap = emptyConfig()
    snap.files = [sound('/a.wav'), sound('/b.wav', { id: 'bbbbbbbb', index: 1 })]
    vi.mocked(loadProject).mockResolvedValue(loaded(emptyConfig(), { marker: 2 }))
    vi.mocked(loadLatestSnapshot).mockResolvedValue(snap)
    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === 'paths_exist_abs' ? [true, true] : false))
    await store.openProject('C:/board/lost.sninja')
    expect(store.configFile.files.map((f) => f.path)).toEqual(['/a.wav', '/b.wav'])
    expect(store.lastOpenReport.recovered).toBe('snapshot')
    // Written back, but without copying the damaged file over the backup.
    expect(vi.mocked(commitProject).mock.calls[0]?.[2]).toMatchObject({ backup: false })
  })

  it('never replaces a project that cannot be read by its backup', async () => {
    const store = boot()
    // A backup exists and is fine. The project is merely locked right now.
    vi.mocked(loadProject).mockImplementation(async (path) => {
      if (path.endsWith('.bak')) return loaded()
      throw new Error('database is locked')
    })
    vi.mocked(invoke).mockImplementation(async () => true)
    await expect(store.openProject('C:/board/locked.sninja')).rejects.toThrow('database is locked')
    expect(copyProject).not.toHaveBeenCalled()
    expect(commitProject).not.toHaveBeenCalled()
    expect(loadProject).toHaveBeenCalledTimes(1)
    const touched = vi.mocked(invoke).mock.calls.map(([cmd]) => cmd)
    expect(touched).not.toContain('delete_file_abs')
    expect(touched).not.toContain('copy_file_to_abs')
  })

  it('keeps the project that was open when another one fails to open', async () => {
    const store = boot()
    const mine = emptyConfig()
    mine.files = [sound('/a.wav', { name: 'Mine' })]
    vi.mocked(loadProject).mockResolvedValueOnce(loaded(mine))
    vi.mocked(invoke).mockImplementation(everythingExists)
    await store.openProject('C:/board/mine.sninja')
    store.renameSound(0, 'Edited')
    const undoBefore = store.undoStack.length

    vi.mocked(loadProject).mockRejectedValueOnce(new Error('file is not a database'))
    await expect(store.openProject('C:/board/broken.sninja')).rejects.toThrow('file is not a database')
    expect(store.currentProjectPath).toBe('C:/board/mine.sninja')
    expect(store.configFile.files[0]?.name).toBe('Edited')
    expect(store.undoStack).toHaveLength(undoBefore)
    expect(store.dirty).toBe(true)
  })

  it('writes nothing when a current project is merely opened', async () => {
    const store = boot()
    const config = emptyConfig()
    config.files = [sound('/a.wav'), sound('/b.wav', { id: 'bbbbbbbb', index: 1 })]
    vi.mocked(loadProject).mockResolvedValue(loaded(config))
    vi.mocked(invoke).mockImplementation(everythingExists)
    await store.openProject('C:/board/project.sninja')
    // Housekeeping (cached durations, file sizes) rides along with the next
    // real save; on its own it never causes one.
    store.writeConfig({ silent: true })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(commitProject).not.toHaveBeenCalled()
    expect(store.dirty).toBe(false)
  })

  it('creates a new project with its first save and looks for nothing to recover', async () => {
    const store = boot()
    const fresh = loaded(emptyConfig(), { isNew: true, marker: 0, formatVersion: null })
    fresh.config.settings.perSoundVolumeV1 = undefined
    vi.mocked(loadProject).mockResolvedValue(fresh)
    await store.openProject('C:/board/new/project.sninja', { create: true })
    expect(loadProject).toHaveBeenCalledWith('C:/board/new/project.sninja', { create: true })
    expect(invoke).not.toHaveBeenCalled()
    expect(commitProject).toHaveBeenCalledTimes(1)
    // Nothing is there that an empty board could wipe out.
    expect(saveConfig).toHaveBeenCalledWith(expect.anything(), expect.anything(), allowEmpty)
    expect(store.lastOpenReport.upgraded).toBe(false)
    expect(store.dirty).toBe(false)
  })

  it('only lets a caller that creates a project open a path without a file', async () => {
    const store = boot()
    await store.openProject('C:/board/project.sninja')
    expect(loadProject).toHaveBeenLastCalledWith('C:/board/project.sninja', { create: undefined })
  })

  it('stamps a file from an older build and stores its original board as a snapshot', async () => {
    const store = boot()
    const old = emptyConfig()
    old.files = [sound('/a.wav')]
    vi.mocked(loadProject).mockResolvedValue(loaded(old, { formatVersion: null }))
    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === 'paths_exist_abs' ? [true] : false))
    await store.openProject('C:/board/old.sninja')
    expect(store.lastOpenReport.upgraded).toBe(true)
    expect(commitProject).toHaveBeenCalledTimes(1)
    expect(vi.mocked(commitProject).mock.calls[0]?.[2]).toMatchObject({ backup: true })
    expect(saveSnapshot).toHaveBeenCalledTimes(1)
    expect(store.dirty).toBe(false)
  })

  it('finds sounds next to the project file when their stored path is gone', async () => {
    const store = boot()
    const config = emptyConfig()
    config.files = [
      sound('C:\\Users\\me\\Music\\Board\\Lolli\\a.wav', { relPath: 'Lolli/a.wav' }),
      sound('C:\\Users\\me\\Music\\Board\\gone.wav', { id: 'bbbbbbbb', index: 1 }),
    ]
    const onDisk = new Set(['/home/deck/Board/Lolli/a.wav'])
    vi.mocked(loadProject).mockResolvedValue(loaded(config))
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd === 'paths_exist_abs') return (args as { paths: string[] }).paths.map((p) => onDisk.has(p))
      return false
    })
    await store.openProject('/home/deck/Board/board.sninja')
    expect(store.lastOpenReport.relinked).toBe(1)
    expect(store.configFile.files[0]?.path).toBe('/home/deck/Board/Lolli/a.wav')
    expect(store.configFile.files[1]?.path).toBe('C:\\Users\\me\\Music\\Board\\gone.wav')
    expect(commitProject).toHaveBeenCalled()
    await store.validateSoundPaths()
    expect(store.missingPaths).toEqual(['C:\\Users\\me\\Music\\Board\\gone.wav'])
  })

  it('uses the own files of a copied project while the original still exists', async () => {
    const store = boot()
    const config = emptyConfig()
    config.files = [
      sound('/music/Board/sounds/a.wav', { relPath: 'sounds/a.wav', name: 'Air Horn' }),
      sound('/music/Board/sounds/b.wav', { id: 'bbbbbbbb', index: 1, relPath: 'sounds/b.wav' }),
      sound('/other/c.wav', { id: 'cccccccc', index: 2 }),
    ]
    // The copy lacks b.wav: the original is better than a missing sound.
    const onDisk = new Set(['/music/Board/sounds/a.wav', '/music/Board/sounds/b.wav', '/other/c.wav', '/backup/Board/sounds/a.wav'])
    vi.mocked(loadProject).mockResolvedValue(loaded(config))
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd === 'paths_exist_abs') return (args as { paths: string[] }).paths.map((p) => onDisk.has(p))
      return false
    })
    await store.openProject('/backup/Board/board.sninja')
    expect(store.configFile.files.map((f) => f.path)).toEqual([
      '/backup/Board/sounds/a.wav', '/music/Board/sounds/b.wav', '/other/c.wav',
    ])
    expect(store.configFile.files[0]?.name).toBe('Air Horn')
  })

  it('unpacks audio stored in the project for sounds missing on this machine', async () => {
    const store = boot()
    const config = emptyConfig()
    config.files = [sound('C:\\far\\away\\kick.wav', { id: 'kick0001' })]
    vi.mocked(loadProject).mockResolvedValue(
      loaded(config, { meta: { projectId: 'pid', embedAudio: true, embedGifs: true, saveOptionsSet: true, folderSync: false } }),
    )
    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === 'paths_exist_abs' ? [false] : false))
    vi.mocked(extractProjectMedia).mockResolvedValue([{ soundId: 'kick0001', path: '/data/project-media/pid/kick.wav' }])
    await store.openProject('/home/deck/Board/board.sninja')
    expect(extractProjectMedia).toHaveBeenCalledWith('/home/deck/Board/board.sninja', 'pid', [])
    // Unpacked and written back in one save, after the board was swapped in.
    expect(commitProject).toHaveBeenCalledTimes(1)
    expect(store.lastOpenReport.extracted).toBe(1)
    expect(store.configFile.files[0]?.path).toBe('/data/project-media/pid/kick.wav')
    expect(vi.mocked(commitProject).mock.calls.at(-1)?.[2]).toMatchObject({ embedAudio: true })
  })

  it('brings undo and redo back with the project', async () => {
    const store = boot()
    const now = emptyConfig()
    now.files = [sound('/a.wav', { name: 'Now' })]
    const earlier = emptyConfig()
    earlier.files = [sound('/a.wav', { name: 'Earlier' })]
    earlier._hid = 7
    const later = emptyConfig()
    later.files = [sound('/a.wav', { name: 'Later' })]
    later._hid = 9
    vi.mocked(loadProject).mockResolvedValue(
      loaded(now, { history: { undo: [earlier], redo: [later], sizes: new Map([[7, 10], [9, 10]]) } }),
    )
    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === 'paths_exist_abs' ? [true] : false))
    await store.openProject('C:/board/project.sninja')
    expect(store.canUndo).toBe(true)
    expect(store.canRedo).toBe(true)

    expect(store.redo()).toBe(true)
    expect(store.configFile.files[0]?.name).toBe('Later')
    expect(store.undo()).toBe(true)
    expect(store.configFile.files[0]?.name).toBe('Now')
    expect(store.undo()).toBe(true)
    expect(store.configFile.files[0]?.name).toBe('Earlier')
    // History ids continue after the stored ones and never reach the live board.
    expect(store.redoStack.every((s) => (s._hid ?? 0) > 9 || s._hid === 9)).toBe(true)
    expect(store.configFile._hid).toBeUndefined()
  })
})

describe('project store autosave', () => {
  beforeEach(reset)

  it('with autosave off, edits stay unsaved until Save', async () => {
    const store = boot()
    store.setAutosave(false)
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    store.renameSound(0, 'B')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(commitProject).not.toHaveBeenCalled()
    expect(store.dirty).toBe(true)
    await store.persistNow()
    expect(commitProject).toHaveBeenCalledTimes(1)
    expect(store.dirty).toBe(false)
  })

  it('with an interval, several edits share one save', async () => {
    const store = boot()
    store.setAutosave(true, 30)
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    store.renameSound(0, 'B')
    await vi.advanceTimersByTimeAsync(20_000)
    store.renameSound(0, 'C')
    expect(commitProject).not.toHaveBeenCalled()
    await flushPersist(store, 10_000)
    expect(commitProject).toHaveBeenCalledTimes(1)
    expect(store.dirty).toBe(false)
  })

  it('saves pending edits when autosave is switched back on', async () => {
    const store = boot()
    store.setAutosave(false)
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    store.renameSound(0, 'B')
    store.setAutosave(true)
    await flushPersist(store)
    expect(commitProject).toHaveBeenCalledTimes(1)
  })

  it('does not mark the project unsaved for playback state or cached metadata', async () => {
    const store = boot()
    store.setAutosave(false)
    store.configFile.files = [sound('/a.wav')]
    store.setActiveSound({ soundindex: 0, status: true })
    store.ReturnStatusAll()
    store.writeConfig({ silent: true })
    await vi.advanceTimersByTimeAsync(1000)
    expect(store.dirty).toBe(false)
    expect(commitProject).not.toHaveBeenCalled()
  })

  it('discard returns to the saved board and its saved history', async () => {
    const store = boot()
    store.setAutosave(false)
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    store.renameSound(0, 'B')
    await store.persistNow()
    expect(store.undoStack).toHaveLength(1)
    store.renameSound(0, 'C')
    store.renameSound(0, 'D')
    await store.discardChanges()
    expect(store.configFile.files[0]?.name).toBe('B')
    expect(store.undoStack).toHaveLength(1)
    expect(store.dirty).toBe(false)
    expect(store.undo()).toBe(true)
    expect(store.configFile.files[0]?.name).toBe('A')
  })

  it('save as copies the project, then writes the current board with the chosen options', async () => {
    const store = boot()
    store.setAutosave(false)
    store.configFile.files = [sound('/a.wav')]
    await store.saveAs('D:/share/board.sninja', { embedAudio: true, embedGifs: false })
    expect(copyProject).toHaveBeenCalledWith('C:/board/project.sninja', 'D:/share/board.sninja')
    expect(store.currentProjectPath).toBe('D:/share/board.sninja')
    expect(store.projectMeta).toMatchObject({ embedAudio: true, embedGifs: false, saveOptionsSet: true, folderSync: false })
    const [path, , options] = vi.mocked(commitProject).mock.calls.at(-1)!
    expect(path).toBe('D:/share/board.sninja')
    expect(options).toMatchObject({ embedAudio: true, embedGifs: false })
  })
})

describe('project store save ordering', () => {
  beforeEach(reset)

  function bootWith(name: string) {
    const store = boot()
    store.setAutosave(false)
    store.configFile.files = [sound('C:/board/sounds/a.wav', { name })]
    return store
  }

  it('writes a copy and never changes the board on screen', async () => {
    const store = bootWith('A')
    store.renameSound(0, 'B')
    const before = JSON.stringify(store.configFile)
    await store.persistNow()
    expect(JSON.stringify(store.configFile)).toBe(before)
    // Where the sound sits relative to the project is worked out on the copy.
    expect(savedBoard().files[0]?.relPath).toBe('sounds/a.wav')
    expect(store.configFile.files[0]?.relPath).toBeUndefined()
    expect(savedBoard()).not.toBe(store.configFile)
  })

  it('keeps an edit made during a save unsaved, and remembers exactly what was written', async () => {
    const store = bootWith('A')
    store.renameSound(0, 'B')
    const held = holdNextCommit()
    const saving = store.persistNow()
    await held.started
    store.renameSound(0, 'C')
    held.finish()
    await saving

    expect(savedBoard().files[0]?.name).toBe('B')
    expect(store.configFile.files[0]?.name).toBe('C')
    expect(store.dirty).toBe(true)
    expect(store.openingSnapshot?.files[0]?.name).toBe('B')

    await store.persistNow()
    expect(savedBoard().files[0]?.name).toBe('C')
    expect(store.dirty).toBe(false)
  })

  it('gives any number of save requests made during a save one follow-up', async () => {
    const store = bootWith('A')
    store.renameSound(0, 'B')
    const held = holdNextCommit()
    const first = store.persistNow()
    await held.started
    const later = ['C', 'D', 'E'].map((name) => {
      store.renameSound(0, name)
      return store.persistNow()
    })
    held.finish()
    await Promise.all([first, ...later])

    expect(commitProject).toHaveBeenCalledTimes(2)
    expect(savedBoard(0).files[0]?.name).toBe('B')
    expect(savedBoard(1).files[0]?.name).toBe('E')
    expect(store.dirty).toBe(false)
  })

  it('still saves for those who asked during a save that then failed', async () => {
    const store = bootWith('A')
    store.renameSound(0, 'B')
    const held = holdNextCommit()
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const first = store.persistNow()
    await held.started
    store.renameSound(0, 'C')
    const second = store.persistNow()
    held.fail(new Error('disk full'))
    await expect(first).rejects.toThrow('disk full')
    await second
    quiet.mockRestore()

    expect(commitProject).toHaveBeenCalledTimes(2)
    expect(savedBoard().files[0]?.name).toBe('C')
    expect(store.dirty).toBe(false)
  })

  it('never writes one project into the file of another when an autosave comes due during an open', async () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    store.renameSound(0, 'Edited A') // starts the autosave timer
    const other = emptyConfig()
    other.files = [sound('/b.wav', { name: 'B', id: 'bbbbbbbb' })]
    const reading = deferred<LoadedProject>()
    vi.mocked(loadProject).mockImplementationOnce(() => reading.promise)
    vi.mocked(invoke).mockImplementation(everythingExists)

    const opening = store.openProject('C:/other/b.sninja', { discardEdits: true })
    await vi.advanceTimersByTimeAsync(1000)
    // The autosave is due, but waits for the open instead of running inside it.
    expect(commitProject).not.toHaveBeenCalled()
    reading.resolve(loaded(other))
    await opening
    await whenProjectOpsIdle()

    expect(store.currentProjectPath).toBe('C:/other/b.sninja')
    expect(store.configFile.files[0]?.name).toBe('B')
    // By then project B is open and has nothing to save.
    expect(commitProject).not.toHaveBeenCalled()
    expect(store.dirty).toBe(false)
  })

  it('does not replace a board that still has unsaved changes, and saves them to its own file', async () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    store.renameSound(0, 'Edited A') // starts the autosave timer
    const reading = deferred<LoadedProject>()
    vi.mocked(loadProject).mockImplementationOnce(() => reading.promise)
    vi.mocked(invoke).mockImplementation(everythingExists)

    const opening = store.openProject('C:/other/b.sninja').catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(1000)
    expect(commitProject).not.toHaveBeenCalled()
    reading.resolve(loaded())
    expect(isEditedDuringOpen(await opening)).toBe(true)
    await whenProjectOpsIdle()

    // The autosave that waited behind the open ran after it.
    expect(store.currentProjectPath).toBe('C:/board/project.sninja')
    expect(commitProject).toHaveBeenCalledTimes(1)
    expect(vi.mocked(commitProject).mock.calls[0]?.[0]).toBe('C:/board/project.sninja')
    expect(savedBoard().files[0]?.name).toBe('Edited A')
    expect(store.dirty).toBe(false)
  })

  it('does not drop an edit made while the save before a project switch was running', async () => {
    const store = bootWith('A')
    store.renameSound(0, 'B')
    const held = holdNextCommit()
    // What the open flow does: save first, then open.
    const saving = store.persistNow()
    await held.started
    store.renameSound(0, 'C')
    held.finish()
    await saving
    expect(savedBoard().files[0]?.name).toBe('B')

    vi.mocked(invoke).mockImplementation(everythingExists)
    const failure = await store.openProject('C:/other/b.sninja').catch((e: unknown) => e)
    expect(isEditedDuringOpen(failure)).toBe(true)
    expect(store.currentProjectPath).toBe('C:/board/project.sninja')
    expect(store.configFile.files[0]?.name).toBe('C')
    expect(store.dirty).toBe(true)
  })

  it('saves the project that is open by then when Save is asked for during an open', async () => {
    const store = bootWith('A')
    const other = emptyConfig()
    other.files = [sound('/b.wav', { name: 'B', id: 'bbbbbbbb' })]
    const reading = deferred<LoadedProject>()
    vi.mocked(loadProject).mockImplementationOnce(() => reading.promise)
    vi.mocked(invoke).mockImplementation(everythingExists)

    const opening = store.openProject('C:/other/b.sninja')
    const saving = store.persistNow()
    reading.resolve(loaded(other))
    await Promise.all([opening, saving])

    expect(commitProject).toHaveBeenCalledTimes(1)
    expect(vi.mocked(commitProject).mock.calls[0]?.[0]).toBe('C:/other/b.sninja')
    expect(savedBoard().files.map((f) => f.name)).toEqual(['B'])
  })

  it('discards to the board a running save wrote, not to the one before it', async () => {
    const store = bootWith('A')
    store.renameSound(0, 'B')
    const held = holdNextCommit()
    const saving = store.persistNow()
    await held.started
    store.renameSound(0, 'C')
    const discarding = store.discardChanges()
    held.finish()
    await Promise.all([saving, discarding])

    expect(store.configFile.files[0]?.name).toBe('B')
    expect(store.dirty).toBe(false)
    // One undo step: the rename that was saved.
    expect(store.undoStack).toHaveLength(1)
    expect(commitProject).toHaveBeenCalledTimes(1)
  })

  it('keeps a project open and unsaved when writing back its repairs fails', async () => {
    const store = boot()
    const old = emptyConfig()
    old.files = [sound('/a.wav')]
    vi.mocked(loadProject).mockResolvedValue(loaded(old, { formatVersion: null }))
    vi.mocked(invoke).mockImplementation(everythingExists)
    vi.mocked(commitProject).mockRejectedValueOnce(new Error('disk full'))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await store.openProject('C:/board/old.sninja')
    quiet.mockRestore()

    expect(store.currentProjectPath).toBe('C:/board/old.sninja')
    expect(store.configFile.files).toHaveLength(1)
    expect(store.dirty).toBe(true)
    expect(store.saveError).toBe('disk full')
    // Autosave tries again on its own.
    await vi.advanceTimersByTimeAsync(1000)
    await whenProjectOpsIdle()
    expect(commitProject).toHaveBeenCalledTimes(2)
    expect(store.dirty).toBe(false)
    expect(store.saveError).toBeNull()
  })

  it('calls an open off when the open project is edited while the other one loads', async () => {
    const store = bootWith('A')
    const other = emptyConfig()
    other.files = [sound('/b.wav', { name: 'B', id: 'bbbbbbbb' })]
    const reading = deferred<LoadedProject>()
    vi.mocked(loadProject).mockImplementationOnce(() => reading.promise)
    vi.mocked(invoke).mockImplementation(everythingExists)

    const opening = store.openProject('C:/other/b.sninja')
    store.renameSound(0, 'Edited while loading')
    reading.resolve(loaded(other))
    const failure = await opening.catch((e: unknown) => e)

    expect(isEditedDuringOpen(failure)).toBe(true)
    expect(store.currentProjectPath).toBe('C:/board/project.sninja')
    expect(store.configFile.files[0]?.name).toBe('Edited while loading')
    expect(store.dirty).toBe(true)
    expect(commitProject).not.toHaveBeenCalled()
    // The file that was read is not the one being worked on: saves of the
    // open project are still checked against what they were checked against.
    expect(adoptLoadedProject).not.toHaveBeenCalled()

    // Once that edit is saved the project opens.
    await store.persistNow()
    vi.mocked(loadProject).mockResolvedValueOnce(loaded(other))
    await store.openProject('C:/other/b.sninja')
    expect(store.currentProjectPath).toBe('C:/other/b.sninja')
  })

  it('opens a project although cached metadata of the old one was filled in meanwhile', async () => {
    const store = bootWith('A')
    const reading = deferred<LoadedProject>()
    vi.mocked(loadProject).mockImplementationOnce(() => reading.promise)
    const opening = store.openProject('C:/other/b.sninja')
    store.writeConfig({ silent: true })
    reading.resolve(loaded())
    await opening
    expect(store.currentProjectPath).toBe('C:/other/b.sninja')
  })

  it('reloads over unsaved changes when that is what was asked for', async () => {
    const store = bootWith('A')
    const onDisk = emptyConfig()
    onDisk.files = [sound('C:/board/sounds/a.wav', { name: 'Theirs' })]
    const reading = deferred<LoadedProject>()
    vi.mocked(loadProject).mockImplementationOnce(() => reading.promise)
    vi.mocked(invoke).mockImplementation(everythingExists)

    const opening = store.openProject('C:/board/project.sninja', { discardEdits: true })
    store.renameSound(0, 'Edited while loading')
    const fromDisk = loaded(onDisk)
    reading.resolve(fromDisk)
    await opening

    expect(store.configFile.files[0]?.name).toBe('Theirs')
    expect(store.dirty).toBe(false)
    expect(adoptLoadedProject).toHaveBeenCalledWith('C:/board/project.sninja', fromDisk)
  })

  const gifRow = { id: 'gif1', mime: 'image/gif', data: 'AAAA', poster: null, byteLen: 3 }

  it('stores an image and puts it on the sound after a running save, not inside it', async () => {
    const store = bootWith('A')
    store.renameSound(0, 'B')
    const held = holdNextCommit()
    const saving = store.persistNow()
    await held.started
    const attaching = store.attachSoundGif(['C:/board/sounds/a.wav'], gifRow, 10, 20)
    // The save that is running cleans out images no sound refers to. The new
    // one is stored only after it, however long that takes.
    await vi.advanceTimersByTimeAsync(5000)
    expect(upsertGifBlob).not.toHaveBeenCalled()
    held.finish()
    await Promise.all([saving, attaching])
    expect(upsertGifBlob).toHaveBeenCalledWith(expect.anything(), gifRow)
    expect(store.configFile.files[0]).toMatchObject({ gifId: 'gif1', gifPosX: 10, gifPosY: 20 })
    expect(store.dirty).toBe(true)
  })

  it('stores an image once for several sounds and leaves out one that is gone', async () => {
    const store = bootWith('A')
    store.configFile.files.push(sound('C:/board/sounds/b.wav', { name: 'B', id: 'bbbbbbbb' }))
    await store.attachSoundGif(
      ['C:/board/sounds/a.wav', 'C:/board/sounds/gone.wav', 'C:/board/sounds/b.wav'], gifRow, 10, 20,
    )
    expect(upsertGifBlob).toHaveBeenCalledTimes(1)
    expect(store.configFile.files.map((f) => f.gifId)).toEqual(['gif1', 'gif1'])
    store.undo()
    expect(store.configFile.files.map((f) => f.gifId)).toEqual([undefined, undefined])
  })

  it('puts an image on the sound it was picked for after the board was rearranged', async () => {
    const store = bootWith('A')
    store.configFile.files.push(sound('C:/board/sounds/b.wav', { name: 'B', id: 'bbbbbbbb' }))
    store.renameSound(0, 'A2')
    const held = holdNextCommit()
    const saving = store.persistNow()
    await held.started
    // Picked for the second sound, which is the first one by the time the
    // image can be stored.
    const attaching = store.attachSoundGif(['C:/board/sounds/b.wav'], gifRow)
    store.configFile.files.reverse()
    held.finish()
    await Promise.all([saving, attaching])
    expect(store.configFile.files.map((f) => f.gifId)).toEqual(['gif1', undefined])
    expect(store.configFile.files[0]?.path).toBe('C:/board/sounds/b.wav')
  })

  it('stores no image when another project was opened in the meantime', async () => {
    const store = bootWith('A')
    const other = emptyConfig()
    // The other project has a sound at the same path.
    other.files = [sound('C:/board/sounds/a.wav', { name: 'Other', id: 'bbbbbbbb' })]
    vi.mocked(loadProject).mockResolvedValueOnce(loaded(other))
    vi.mocked(invoke).mockImplementation(everythingExists)

    const opening = store.openProject('C:/other/b.sninja')
    const attaching = store.attachSoundGif(['C:/board/sounds/a.wav'], gifRow).catch((e: unknown) => e)
    await opening
    expect(await attaching).toBeInstanceOf(Error)
    expect(upsertGifBlob).not.toHaveBeenCalled()
    expect(store.configFile.files[0]?.gifId).toBeUndefined()
  })

  it('puts an image on the sound it was picked for when the board changes while it is written', async () => {
    const store = bootWith('A')
    store.configFile.files.push(sound('C:/board/sounds/b.wav', { name: 'B', id: 'bbbbbbbb' }))
    const writing = deferred()
    vi.mocked(upsertGifBlob).mockImplementationOnce(() => writing.promise)
    const attaching = store.attachSoundGif(['C:/board/sounds/b.wav'], gifRow)
    await vi.advanceTimersByTimeAsync(0)
    expect(upsertGifBlob).toHaveBeenCalled()
    store.configFile.files.reverse()
    writing.resolve()
    await attaching
    expect(store.configFile.files.map((f) => [f.path, f.gifId])).toEqual([
      ['C:/board/sounds/b.wav', 'gif1'],
      ['C:/board/sounds/a.wav', undefined],
    ])
  })

  it('puts no image anywhere when the sound is removed while it is written', async () => {
    const store = bootWith('A')
    store.configFile.files.push(sound('C:/board/sounds/b.wav', { name: 'B', id: 'bbbbbbbb' }))
    const writing = deferred()
    vi.mocked(upsertGifBlob).mockImplementationOnce(() => writing.promise)
    const attaching = store.attachSoundGif(['C:/board/sounds/a.wav'], gifRow).catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(0)
    store.configFile.files.shift()
    writing.resolve()
    expect(await attaching).toBeInstanceOf(Error)
    expect(store.configFile.files.map((f) => f.gifId)).toEqual([undefined])
  })

  it('raises the conflict question when an image is refused because the file changed elsewhere', async () => {
    const store = bootWith('A')
    vi.mocked(upsertGifBlob).mockRejectedValueOnce(conflict())
    const refused = await store.attachSoundGif(['C:/board/sounds/a.wav'], gifRow).catch((e: unknown) => e)
    expect(refused).toBeInstanceOf(Error)
    expect(store.saveConflict).toBe(true)
    expect(store.conflictCount).toBe(1)
    expect(store.configFile.files[0]?.gifId).toBeUndefined()
  })

  it('stores no image for a sound that was removed in the meantime', async () => {
    const store = bootWith('A')
    store.renameSound(0, 'B')
    const held = holdNextCommit()
    const saving = store.persistNow()
    await held.started
    const attaching = store.attachSoundGif(['C:/board/sounds/a.wav'], gifRow).catch((e: unknown) => e)
    store.configFile.files = []
    held.finish()
    await saving
    expect(await attaching).toBeInstanceOf(Error)
    expect(upsertGifBlob).not.toHaveBeenCalled()
  })
})

describe('project store save as', () => {
  beforeEach(reset)

  function bootSaved() {
    const store = boot()
    store.setAutosave(false)
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    return store
  }

  it('stays on the original project when the copy cannot be written', async () => {
    const store = bootSaved()
    vi.mocked(saveHistory).mockResolvedValueOnce(new Map([[1, 10]]))
    store.renameSound(0, 'B')
    await store.persistNow()
    store.renameSound(0, 'C')
    vi.mocked(commitProject).mockRejectedValueOnce(new Error('disk full'))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(
      store.saveAs('D:/elsewhere/copy.sninja', { embedAudio: true, embedGifs: false }),
    ).rejects.toThrow('disk full')
    quiet.mockRestore()

    expect(store.currentProjectPath).toBe('C:/board/project.sninja')
    expect(store.projectMeta.embedAudio).toBe(false)
    expect(store.dirty).toBe(true)
    // The next save goes to the original, with the history it already holds.
    await store.persistNow()
    expect(vi.mocked(commitProject).mock.calls.at(-1)?.[0]).toBe('C:/board/project.sninja')
    expect(vi.mocked(saveHistory).mock.calls.at(-1)?.[3].size).toBe(1)
    expect(savedBoard().files[0]?.name).toBe('C')
  })

  it('sends the whole history into the copy', async () => {
    const store = bootSaved()
    vi.mocked(saveHistory).mockResolvedValueOnce(new Map([[1, 10]]))
    store.renameSound(0, 'B')
    await store.persistNow()
    await store.saveAs('D:/elsewhere/copy.sninja')
    // Another program may have saved the original in between.
    expect(vi.mocked(saveHistory).mock.calls.at(-1)?.[3].size).toBe(0)
    expect(store.currentProjectPath).toBe('D:/elsewhere/copy.sninja')
  })

  it('writes the board into the new file when the original is gone', async () => {
    const store = bootSaved()
    store.renameSound(0, 'B')
    vi.mocked(copyProject).mockRejectedValueOnce(new Error('Project not found: C:/board/project.sninja'))
    vi.mocked(projectFileExists).mockResolvedValueOnce(false)
    await store.saveAs('D:/elsewhere/rescued.sninja')

    expect(store.currentProjectPath).toBe('D:/elsewhere/rescued.sninja')
    expect(vi.mocked(commitProject).mock.calls.at(-1)?.[0]).toBe('D:/elsewhere/rescued.sninja')
    // Whatever was at that path before is backed up.
    expect(vi.mocked(commitProject).mock.calls.at(-1)?.[2]).toMatchObject({ backup: true })
    expect(savedBoard().files[0]?.name).toBe('B')
    expect(store.dirty).toBe(false)
    // Recovery copies of the board that was there are not this board's.
    expect(tx.execute).toHaveBeenCalledWith('DELETE FROM snapshots')
  })

  it('leaves the recovery copies alone in an ordinary save and in a copy', async () => {
    const store = bootSaved()
    store.renameSound(0, 'B')
    await store.persistNow()
    await store.saveAs('D:/elsewhere/copy.sninja')
    expect(tx.execute).not.toHaveBeenCalledWith('DELETE FROM snapshots')
  })

  it('saves again later when a copy could not be written and autosave is on', async () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    store.renameSound(0, 'B')
    vi.mocked(commitProject).mockRejectedValueOnce(new Error('disk full'))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(store.saveAs('D:/elsewhere/copy.sninja')).rejects.toThrow('disk full')
    quiet.mockRestore()

    vi.mocked(commitProject).mockClear()
    await flushPersist(store, 5000)
    expect(vi.mocked(commitProject).mock.calls.at(-1)?.[0]).toBe('C:/board/project.sninja')
    expect(store.dirty).toBe(false)
  })

  it('fails when the original is there but cannot be copied', async () => {
    const store = bootSaved()
    vi.mocked(copyProject).mockRejectedValueOnce(new Error('in use by another program'))
    await expect(store.saveAs('D:/elsewhere/copy.sninja')).rejects.toThrow('in use')
    expect(store.currentProjectPath).toBe('C:/board/project.sninja')
    expect(commitProject).not.toHaveBeenCalled()
  })

  it('tells files apart by case only on Linux', async () => {
    const before = osName.value
    try {
      const store = useProjectStore()
      store.setAutosave(false)
      osName.value = 'linux'
      store.setCurrentProjectPath('/home/deck/Board.sninja')
      await store.saveAs('/home/deck/board.sninja')
      expect(copyProject).toHaveBeenCalledWith('/home/deck/Board.sninja', '/home/deck/board.sninja')

      // A Mac's file system does not, as it comes.
      vi.mocked(copyProject).mockClear()
      osName.value = 'macos'
      store.setCurrentProjectPath('/Users/me/Board.sninja')
      await store.saveAs('/Users/me/board.sninja')
      expect(copyProject).not.toHaveBeenCalled()

      osName.value = 'windows'
      store.setCurrentProjectPath('C:\\Board\\Project.sninja')
      await store.saveAs('c:/board/project.sninja')
      expect(copyProject).not.toHaveBeenCalled()
    } finally {
      osName.value = before
    }
  })

  it('creates an imported board as a new project, and never over one that is there', async () => {
    const store = bootSaved()
    const incoming = emptyConfig()
    incoming.files = [sound('/x.wav', { name: 'X', id: 'xxxxxxxx' })]
    await store.importConfig(incoming, 'D:/elsewhere/imported.sninja')
    // The save is told to expect no project at that path.
    expect(expectNewProject).toHaveBeenCalledWith('D:/elsewhere/imported.sninja')
    expect(forgetProject).not.toHaveBeenCalledWith('D:/elsewhere/imported.sninja')
  })

  it('stays on the open project, as it was, when an import finds a project at its path', async () => {
    const store = bootSaved()
    vi.mocked(saveHistory).mockResolvedValueOnce(new Map([[1, 10]]))
    store.renameSound(0, 'B')
    await store.persistNow()
    store.renameSound(0, 'C') // unsaved
    const board = store.configFile
    const undo = store.undoStack.length

    const incoming = emptyConfig()
    incoming.files = [sound('/x.wav', { name: 'X', id: 'xxxxxxxx' })]
    vi.mocked(commitProject).mockRejectedValueOnce(conflict())
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const refused = await store.importConfig(incoming, 'D:/elsewhere/theirs.sninja').catch((e: unknown) => e)
    quiet.mockRestore()
    expect(refused).toBeInstanceOf(Error)

    expect(store.currentProjectPath).toBe('C:/board/project.sninja')
    expect(store.configFile).toBe(board)
    expect(store.configFile.files[0]?.name).toBe('C')
    expect(store.undoStack).toHaveLength(undo)
    expect(store.openingSnapshot?.files[0]?.name).toBe('B')
    expect(store.dirty).toBe(true)
    // Not a change to this project's file: nothing for the user to decide.
    expect(store.saveConflict).toBe(false)
    expect(store.conflictCount).toBe(0)
    expect(forgetProject).toHaveBeenCalledWith('D:/elsewhere/theirs.sninja')

    // The next save writes the open project, to its own file, with the
    // history it already holds, and Discard still goes back to its last save.
    await store.persistNow()
    expect(vi.mocked(commitProject).mock.calls.at(-1)?.[0]).toBe('C:/board/project.sninja')
    expect(savedBoard().files[0]?.name).toBe('C')
    expect(vi.mocked(saveHistory).mock.calls.at(-1)?.[3].size).toBe(1)
  })

  it('goes on autosaving the open project after an import that could not be written', async () => {
    const store = boot() // autosave on
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    store.renameSound(0, 'B')
    vi.mocked(commitProject).mockRejectedValueOnce(new Error('disk full'))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(store.importConfig(emptyConfig(), 'D:/elsewhere/new.sninja')).rejects.toThrow('disk full')
    quiet.mockRestore()
    expect(store.dirty).toBe(true)

    vi.mocked(commitProject).mockClear()
    await flushPersist(store, 5000)
    expect(vi.mocked(commitProject).mock.calls.at(-1)?.[0]).toBe('C:/board/project.sninja')
    expect(savedBoard().files[0]?.name).toBe('B')
    expect(store.dirty).toBe(false)
  })

  it('leaves no project open when the very first one cannot be created by an import', async () => {
    const store = useProjectStore()
    const incoming = emptyConfig()
    incoming.files = [sound('/x.wav', { name: 'X', id: 'xxxxxxxx' })]
    vi.mocked(commitProject).mockRejectedValueOnce(conflict())
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(store.importConfig(incoming, 'D:/elsewhere/theirs.sninja')).rejects.toThrow()
    quiet.mockRestore()
    expect(store.currentProjectPath).toBeNull()
    expect(store.configFile.files).toHaveLength(0)
    expect(store.dirty).toBe(false)
    expect(store.conflictCount).toBe(0)
  })

  it('writes over the file the user picked when no project is open', async () => {
    const store = useProjectStore()
    store.setAutosave(false)
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    await store.saveAs('D:/elsewhere/picked.sninja')
    expect(forgetProject).toHaveBeenCalledWith('D:/elsewhere/picked.sninja')
    expect(expectNewProject).not.toHaveBeenCalled()
    expect(store.currentProjectPath).toBe('D:/elsewhere/picked.sninja')
    expect(savedBoard().files[0]?.name).toBe('A')
  })

  it('keeps nothing of the previous project when a board is imported as a new one', async () => {
    const store = bootSaved()
    store.renameSound(0, 'B')
    await store.persistNow()
    vi.mocked(saveSnapshot).mockClear()
    const incoming = emptyConfig()
    incoming.files = [sound('/x.wav', { name: 'X', id: 'xxxxxxxx' })]
    await store.importConfig(incoming, 'D:/elsewhere/imported.sninja')
    // The first save of a session stores the board as opened for recovery.
    // The board of the other project is not this file's history.
    expect(saveSnapshot).not.toHaveBeenCalled()
    expect(store.openingSnapshot?.files[0]?.name).toBe('X')
    expect(store.undoStack).toHaveLength(0)
  })
})

describe('project store file changed elsewhere', () => {
  beforeEach(reset)

  async function refusedSave() {
    const store = boot()
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    // The first save stores one history entry in the file.
    vi.mocked(saveHistory).mockResolvedValueOnce(new Map([[1, 10]]))
    store.renameSound(0, 'B')
    await store.persistNow()
    store.renameSound(0, 'C')
    vi.mocked(commitProject).mockRejectedValueOnce(conflict())
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(store.persistNow()).rejects.toThrow('PROJECT_CHANGED')
    quiet.mockRestore()
    return store
  }

  it('flags the conflict, keeps the edit and stops saving on its own', async () => {
    const store = await refusedSave()
    expect(store.saveConflict).toBe(true)
    expect(store.conflictCount).toBe(1)
    expect(store.dirty).toBe(true)
    expect(store.configFile.files[0]?.name).toBe('C')
    // The file holds someone else's version: what was saved last is unchanged.
    expect(store.openingSnapshot?.files[0]?.name).toBe('B')

    store.renameSound(0, 'D')
    await vi.advanceTimersByTimeAsync(60_000)
    await whenProjectOpsIdle()
    expect(commitProject).toHaveBeenCalledTimes(2)
    expect(store.dirty).toBe(true)
  })

  it('counts every refused save, so each one can be asked about', async () => {
    const store = await refusedSave()
    vi.mocked(commitProject).mockRejectedValueOnce(conflict())
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    // Save again after the question was put off: refused again, asked again.
    await expect(store.persistNow()).rejects.toThrow('PROJECT_CHANGED')
    quiet.mockRestore()
    expect(store.saveConflict).toBe(true)
    expect(store.conflictCount).toBe(2)
  })

  it('does not report a conflict found by an autosave as a save error', async () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    vi.mocked(commitProject).mockRejectedValueOnce(conflict())
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    store.renameSound(0, 'B')
    await vi.advanceTimersByTimeAsync(1000)
    await whenProjectOpsIdle()
    quiet.mockRestore()
    expect(store.saveConflict).toBe(true)
    expect(store.saveError).toBeNull()
  })

  it('overwrites when told to, sends the whole history again and ends the conflict', async () => {
    const store = await refusedSave()
    await store.persistNow({ force: true })
    // The other program's version is kept as the backup.
    expect(vi.mocked(commitProject).mock.calls.at(-1)?.[2]).toMatchObject({ force: true, backup: true })
    // Nothing is assumed about the history the other version holds.
    expect(vi.mocked(saveHistory).mock.calls.at(-1)?.[3].size).toBe(0)
    expect(vi.mocked(saveHistory).mock.calls.at(-2)?.[3].size).toBe(1)
    expect(store.saveConflict).toBe(false)
    expect(store.dirty).toBe(false)
    expect(savedBoard().files[0]?.name).toBe('C')

    // Autosave works again.
    store.renameSound(0, 'D')
    await flushPersist(store)
    expect(savedBoard().files[0]?.name).toBe('D')
  })

  it('saves a copy with the whole history and leaves the conflict behind', async () => {
    const store = await refusedSave()
    await store.saveAs('C:/board/project copy.sninja')
    expect(copyProject).toHaveBeenCalledWith('C:/board/project.sninja', 'C:/board/project copy.sninja')
    expect(vi.mocked(commitProject).mock.calls.at(-1)?.[0]).toBe('C:/board/project copy.sninja')
    expect(vi.mocked(saveHistory).mock.calls.at(-1)?.[3].size).toBe(0)
    expect(store.saveConflict).toBe(false)
    expect(store.dirty).toBe(false)
  })

  it('discarding drops the edits but not the conflict: the file still holds the other version', async () => {
    const store = await refusedSave()
    await store.discardChanges()
    expect(store.configFile.files[0]?.name).toBe('B')
    expect(store.dirty).toBe(false)
    expect(store.saveConflict).toBe(true)
    expect(commitProject).toHaveBeenCalledTimes(2)
  })
})

describe('project store board edits', () => {
  beforeEach(reset)

  it('adds, renames, reorders, and removes tabs', () => {
    const store = boot()
    store.addTab('  ')
    store.addTab('Lolli')
    store.addTab('Lolli')
    store.addTab('Memes')
    expect(store.configFile.tabList.map((t) => t.name)).toEqual(['Lolli', 'Memes'])
    store.reorderTabs('Memes', 'Lolli')
    expect(store.configFile.tabList.map((t) => t.name)).toEqual(['Memes', 'Lolli'])
    store.renameTab('Memes', 'Jokes')
    store.removeTab('Jokes')
    expect(store.configFile.tabList.map((t) => t.name)).toEqual(['Lolli'])
  })

  it('removing a tab takes it off every sound, so it cannot come back on reopen', () => {
    const store = boot()
    store.addTab('Lolli')
    store.configFile.files = [sound('/a.wav', { tabs: ['All', 'Lolli'], tabIndexes: { Lolli: 0 } })]
    store.removeTab('Lolli')
    expect(store.configFile.files[0]?.tabs).toEqual(['All'])
    expect(store.configFile.files[0]?.tabIndexes).toEqual({})
  })

  it('clamps volume, ignores an unchanged value, and toggles loop', () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav', { volume: 0.5 })]
    store.setSoundVolume(['/a.wav'], 5)
    expect(store.configFile.files[0]?.volume).toBe(1)
    const undoLen = store.undoStack.length
    store.setSoundVolume(['/a.wav'], 1)
    expect(store.undoStack.length).toBe(undoLen)
    store.setSoundVolume(['/a.wav'], -1)
    expect(store.configFile.files[0]?.volume).toBe(0)
    store.setSoundLoop(['/a.wav'], true)
    expect(store.configFile.files[0]?.looping).toBe(true)
    const afterLoop = store.undoStack.length
    store.setSoundLoop(['/a.wav'], true)
    expect(store.undoStack.length).toBe(afterLoop)
  })

  describe('sounds added to a place of their own', () => {
    const groupOf = (store: ReturnType<typeof boot>, tab: string) =>
      store.captureBoardLayout(tab).groups.map(({ id, paths }) => ({ id, paths }))

    it('go into an existing group of a tab', () => {
      const store = boot()
      store.addTab('Memes')
      store.configFile.separators = [{ id: 'g1', tab: 'Memes', position: 0, name: 'Horns' }]
      store.addFiles([sound('/a.wav', { tabs: ['All', 'Memes'] })], { tab: 'Memes', group: { id: 'g1' } })
      expect(groupOf(store, 'Memes')).toEqual([{ id: 'g1', paths: ['/a.wav'] }])
    })

    it('make the tab and the group they name, in one undo step', () => {
      const store = boot()
      const steps = store.undoStack.length
      store.addFiles(
        [sound('/a.wav', { tabs: ['All', 'Party'] }), sound('/b.wav', { tabs: ['All', 'Party'] })],
        { tab: 'Party', group: { id: 'g9', create: true }, groupName: 'Horns' },
      )
      expect(store.configFile.tabList.map((t) => t.name)).toEqual(['Party'])
      expect(store.configFile.separators).toMatchObject([{ id: 'g9', tab: 'Party', name: 'Horns' }])
      expect(groupOf(store, 'Party')).toEqual([{ id: 'g9', paths: ['/a.wav', '/b.wav'] }])
      expect(store.undoStack.length).toBe(steps + 1)
      store.undo()
      expect(store.configFile.tabList).toEqual([])
      expect(store.configFile.files).toEqual([])
    })

    it('stay out of the groups when none is wanted', () => {
      const store = boot()
      store.addTab('Memes')
      store.configFile.separators = [{ id: 'g1', tab: 'Memes', position: 0 }]
      store.addFiles([sound('/a.wav', { tabs: ['All', 'Memes'] })], { tab: 'Memes', group: null })
      expect(store.captureBoardLayout('Memes').orphans).toEqual(['/a.wav'])
    })
  })

  describe('changes to several sounds', () => {
    const paths = ['/a.wav', '/b.wav']
    function three() {
      const store = boot()
      store.addTab('Memes')
      const tag = store.addTag('Hits', '#ffffff')
      store.configFile.files = [
        sound('/a.wav', { id: 'aaaaaaaa', tabs: ['All', 'Memes'], tagIds: [tag.id] }),
        sound('/b.wav', { id: 'bbbbbbbb', index: 1 }),
        sound('/c.wav', { id: 'cccccccc', index: 2 }),
      ]
      return { store, tag, steps: store.undoStack.length }
    }

    it('are one undo step each', () => {
      const { store, steps } = three()
      store.renameSounds([{ path: '/a.wav', name: 'Drum 1' }, { path: '/b.wav', name: 'Drum 2' }])
      store.setSoundVolume(paths, 0.3)
      store.setSoundLoop(paths, true)
      store.setSoundGif(paths, 'gif', 10, 20)
      expect(store.undoStack.length).toBe(steps + 4)
      const [a, b, c] = store.configFile.files
      expect([a?.name, b?.name, c?.name]).toEqual(['Drum 1', 'Drum 2', '/c.wav'])
      expect([a?.volume, b?.volume, c?.volume]).toEqual([0.3, 0.3, 1])
      expect([!!a?.looping, !!b?.looping, !!c?.looping]).toEqual([true, true, false])
      expect([a?.gifId, b?.gifId, c?.gifId]).toEqual(['gif', 'gif', undefined])
      store.undo()
      expect(store.configFile.files.map((f) => f.gifId)).toEqual([undefined, undefined, undefined])
    })

    it('leave no undo step when nothing changes', () => {
      const { store, steps } = three()
      store.renameSounds([{ path: '/a.wav', name: '/a.wav' }, { path: '/gone.wav', name: 'x' }])
      store.toggleSoundTab(['/gone.wav'], 'Memes')
      expect(store.undoStack.length).toBe(steps)
    })

    it('put all on a tab when only some are on it, then take all off', () => {
      const { store } = three()
      store.toggleSoundTab(paths, 'Memes')
      expect(store.configFile.files.map((f) => f.tabs.includes('Memes'))).toEqual([true, true, false])
      store.toggleSoundTab(paths, 'Memes')
      expect(store.configFile.files.map((f) => f.tabs)).toEqual([['All'], ['All'], ['All']])
    })

    it('give all a tag when only some have it, then take it from all', () => {
      const { store, tag } = three()
      store.toggleSoundTag(paths, tag.id)
      expect(store.configFile.files.map((f) => f.tagIds ?? [])).toEqual([[tag.id], [tag.id], []])
      store.toggleSoundTag(paths, tag.id)
      expect(store.configFile.files.map((f) => f.tagIds ?? [])).toEqual([[], [], []])
    })
  })

  it('adds, toggles, and removes a tag', () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav')]
    const tag = store.addTag('Hits', '#ffffff')
    store.toggleSoundTag(['/a.wav'], tag.id)
    expect(store.configFile.files[0]?.tagIds).toEqual([tag.id])
    store.removeTag(tag.id)
    expect(store.configFile.tags).toEqual([])
    expect(store.configFile.files[0]?.tagIds).toEqual([])
  })

  it('adds and removes a separator', () => {
    const store = boot()
    store.addSeparator('All', 1, 'Group')
    expect(store.configFile.separators).toHaveLength(1)
    expect(store.configFile.separators[0]?.name).toBe('Group')
    store.removeSeparator(store.configFile.separators[0]!.id)
    expect(store.configFile.separators).toEqual([])
  })

  it('gives a new group a whole-number slot between its neighbours', () => {
    const store = boot()
    store.configFile.files = [
      sound('/a.wav', { index: 0 }),
      sound('/b.wav', { id: 'bbbbbbbb', index: 1 }),
      sound('/c.wav', { id: 'cccccccc', index: 2 }),
    ]
    store.addSeparator('All', 0.5, 'Group')
    expect(store.captureBoardLayout('All')).toEqual({
      orphans: ['/a.wav'],
      groups: [{ id: store.configFile.separators[0]!.id, paths: ['/b.wav', '/c.wav'] }],
    })
    const slots = [...store.configFile.files.map((f) => f.index), store.configFile.separators[0]!.position]
    expect(slots.every(Number.isInteger)).toBe(true)
    expect(new Set(slots).size).toBe(4)
  })

  it('reorders sounds on All', () => {
    const store = boot()
    store.configFile.files = [
      sound('/a.wav', { index: 0 }),
      sound('/b.wav', { id: 'bbbbbbbb', index: 1 }),
    ]
    store.reorderSounds(0, 1, 'All')
    expect(store.configFile.files.find((f) => f.path === '/a.wav')?.index).toBe(1)
    expect(store.configFile.files.find((f) => f.path === '/b.wav')?.index).toBe(0)
  })

  it('keeps hidden sounds in their groups when a filtered view is rearranged', () => {
    const store = boot()
    store.configFile.files = [
      sound('/a.wav', { index: 0 }),
      sound('/b.wav', { id: 'bbbbbbbb', index: 2 }),
      sound('/c.wav', { id: 'cccccccc', index: 3 }),
      sound('/d.wav', { id: 'dddddddd', index: 5 }),
    ]
    store.configFile.separators = [
      { id: 'g1', tab: 'All', position: 1 },
      { id: 'g2', tab: 'All', position: 4 },
    ]
    // A search shows only a + d; the user drops "a" behind "d" in group g2.
    store.applyBoardLayout('All', {
      orphans: [],
      groups: [{ id: 'g1', paths: [] }, { id: 'g2', paths: ['/d.wav', '/a.wav'] }],
    })
    expect(store.captureBoardLayout('All')).toEqual({
      orphans: [],
      groups: [{ id: 'g1', paths: ['/b.wav', '/c.wav'] }, { id: 'g2', paths: ['/d.wav', '/a.wav'] }],
    })
  })

  it('keeps buttons where they are put, until they change their group', () => {
    const store = boot()
    store.configFile.files = [
      sound('/a.wav', { index: 1 }),
      sound('/b.wav', { id: 'bbbbbbbb', index: 2 }),
      sound('/c.wav', { id: 'cccccccc', index: 4 }),
    ]
    store.configFile.separators = [
      { id: 'g1', tab: 'All', position: 0 },
      { id: 'g2', tab: 'All', position: 3 },
    ]
    const layout = { orphans: [], groups: [{ id: 'g1', paths: ['/b.wav', '/a.wav'] }, { id: 'g2', paths: ['/c.wav'] }] }
    store.placeSounds('All', layout, {
      '/a.wav': { x: 20, y: 0 }, '/b.wav': { x: 0, y: 4 }, '/c.wav': { x: 8, y: 2 }, '/gone.wav': { x: 1, y: 1 },
    })
    store.updateSeparator('g2', { height: 30 })
    const spots = () => store.configFile.files.map((f) => f.tabSpots?.All)
    expect(store.captureBoardLayout('All')).toEqual(layout)
    expect(spots()).toEqual([{ x: 20, y: 0 }, { x: 0, y: 4 }, { x: 8, y: 2 }])

    // Sorting inside a group leaves the places alone, moving out of it does not.
    store.applyBoardLayout('All', { orphans: [], groups: [{ id: 'g1', paths: ['/a.wav'] }, { id: 'g2', paths: ['/b.wav', '/c.wav'] }] })
    expect(spots()).toEqual([{ x: 20, y: 0 }, undefined, { x: 8, y: 2 }])
    store.undo()

    store.resetPlacement('All', 'g1')
    expect(spots()).toEqual([undefined, undefined, { x: 8, y: 2 }])
    expect(store.separators.map((s) => s.height)).toEqual([undefined, 30])
    store.resetPlacement('All')
    expect(spots()).toEqual([undefined, undefined, undefined])
    expect(store.separators.map((s) => s.height)).toEqual([undefined, undefined])
    store.undo()

    // What was in a group that is gone is now in the one before it.
    store.removeSeparator('g2')
    expect(spots()[2]).toBeUndefined()
  })

  it('undoes and redoes one edit, and caps the undo stack', () => {
    const store = boot()
    store.configFile.files = [sound('/a.wav', { name: 'A' })]
    store.renameSound(0, 'Z')
    expect(store.configFile.files[0]?.name).toBe('Z')
    expect(store.undo()).toBe(true)
    expect(store.configFile.files[0]?.name).toBe('A')
    expect(store.redo()).toBe(true)
    expect(store.configFile.files[0]?.name).toBe('Z')

    for (let i = 0; i < 51; i++) store.renameSound(0, `n${i}`)
    expect(store.undoStack.length).toBe(50)
  })

  it('discards edits back to the opening snapshot without saving', async () => {
    const store = boot()
    const opened = emptyConfig()
    opened.files = [sound('/a.wav', { name: 'A' })]
    store.configFile = JSON.parse(JSON.stringify(opened))
    store.openingSnapshot = JSON.parse(JSON.stringify(opened))
    store.renameSound(0, 'B')
    await store.discardChanges()
    expect(store.configFile.files[0]?.name).toBe('A')
    expect(store.dirty).toBe(false)
    expect(saveConfig).not.toHaveBeenCalled()
  })
})

describe('project store convert to folder project', () => {
  beforeEach(reset)

  /**
   * A project folder that holds what the store put there: answers the
   * folder commands the way the backend does, as far as a conversion goes.
   */
  function fakeFolder() {
    const scans = new Map<string, { dirs: unknown[]; files: unknown[] }>()
    const ops: { root: string; op: string; from?: string; target?: string; dir?: string }[] = []
    const calls: { cmd: string; args: Record<string, unknown> }[] = []
    vi.mocked(invoke).mockImplementation(async (cmd: string, args?: unknown) => {
      const a = (args ?? {}) as Record<string, unknown>
      calls.push({ cmd, args: a })
      const root = String(a.root ?? '')
      const disk = scans.get(root) ?? { dirs: [], files: [] }
      scans.set(root, disk)
      const sounds = `${root}/sounds`
      if (cmd === 'folder_scan') return { soundsDir: sounds, dirs: [...disk.dirs], files: [...disk.files] }
      if (cmd !== 'folder_apply') return false
      return (a.ops as { op: string; from?: string; target?: string; dir?: string }[]).map((op) => {
        ops.push({ root, ...op })
        const dir = op.dir ? `${sounds}/${op.dir}` : sounds
        if (op.op === 'makeDir') {
          disk.dirs.push({ rel: op.dir, abs: dir, linked: false, missing: false })
          return { ok: true, path: dir, error: null }
        }
        if (op.op === 'copyFile') {
          const path = `${dir}/${op.from!.split('/').pop()}`
          disk.files.push({ dir: op.dir, path, link: false, missing: false, size: 8, mtimeMs: 1 })
          return { ok: true, path, error: null }
        }
        if (op.op === 'writeLink') {
          disk.files.push({ dir: op.dir, path: op.target, link: true, missing: false, size: 8, mtimeMs: 1 })
          return { ok: true, path: null, error: null }
        }
        return { ok: true, path: null, error: null }
      }) as never
    })
    return { ops, calls }
  }

  function bootOld() {
    const store = boot()
    store.setAutosave(false)
    store.projectMeta = { projectId: 'pid', embedAudio: true, embedGifs: true, saveOptionsSet: true, folderSync: false }
    store.configFile.tabList = [{ name: 'Memes' }]
    store.configFile.files = [sound('/music/a.wav', { name: 'A', tabs: ['All', 'Memes'], gifId: 'gif1' })]
    return store
  }

  it('converts the project where it is: sounds copied in, nothing stored inside any more', async () => {
    const disk = fakeFolder()
    const store = bootOld()
    await store.saveAs('C:/board/project.sninja', undefined, { toFolder: { link: false } })

    expect(store.currentProjectPath).toBe('C:/board/project.sninja')
    expect(store.folderRoot).toBe('C:/board')
    expect(store.projectMeta).toMatchObject({ folderSync: true, embedAudio: false, embedGifs: false })
    expect(copyProject).not.toHaveBeenCalled()
    expect(disk.calls.find((c) => c.cmd === 'folder_adopt_gifs')?.args).toEqual({ root: 'C:/board', ids: ['gif1'] })
    // A copy, never a move: the original stays where it is.
    expect(disk.ops.filter((o) => o.from === '/music/a.wav').map((o) => o.op)).toEqual(['copyFile'])
    expect(store.configFile.files[0]?.path).toBe('C:/board/sounds/Memes/a.wav')
    expect(savedBoard().files[0]?.path).toBe('C:/board/sounds/Memes/a.wav')
    expect(vi.mocked(commitProject).mock.calls.at(-1)?.[0]).toBe('C:/board/project.sninja')
  })

  it('converts a copy in another folder', async () => {
    const disk = fakeFolder()
    const store = bootOld()
    await store.saveAs('D:/new/project.sninja', undefined, { toFolder: { link: false } })

    expect(copyProject).toHaveBeenCalledWith('C:/board/project.sninja', 'D:/new/project.sninja')
    expect(store.folderRoot).toBe('D:/new')
    expect(disk.ops.every((o) => o.root === 'D:/new')).toBe(true)
    expect(store.configFile.files[0]?.path).toBe('D:/new/sounds/Memes/a.wav')
  })

  it('links the sounds instead when asked to', async () => {
    const disk = fakeFolder()
    const store = bootOld()
    await store.saveAs('C:/board/project.sninja', undefined, { toFolder: { link: true } })

    expect(disk.ops.some((o) => o.op === 'copyFile')).toBe(false)
    expect(disk.ops.some((o) => o.op === 'writeLink' && o.target === '/music/a.wav')).toBe(true)
    expect(store.configFile.files[0]?.path).toBe('/music/a.wav')
    expect(store.projectMeta.folderSync).toBe(true)
  })

  describe('opening a project into a folder of its own', () => {
    const OLD = 'E:/old/Party.sninja'
    const NEW = 'E:/old/Party/project.sninja'

    function oldProject() {
      vi.mocked(loadProject).mockResolvedValue(loaded({
        ...emptyConfig(),
        tabList: [{ name: 'Memes' }],
        files: [sound('/music/a.wav', { id: 's1', name: 'A', tabs: ['All', 'Memes'], gifId: 'gif1' })],
      }, {
        meta: { projectId: 'old', embedAudio: true, embedGifs: true, saveOptionsSet: true, folderSync: false },
      }))
    }

    it('fills the folder, writes there and never to the old file', async () => {
      const disk = fakeFolder()
      const store = boot()
      oldProject()
      await store.openProject(OLD, { saveTo: { target: NEW, link: false } })

      expect(store.currentProjectPath).toBe(NEW)
      expect(store.folderRoot).toBe('E:/old/Party')
      expect(store.configFile.files.map((f) => f.path)).toEqual(['E:/old/Party/sounds/Memes/a.wav'])
      expect(savedBoard().files[0]?.path).toBe('E:/old/Party/sounds/Memes/a.wav')
      expect(copyProject).toHaveBeenCalledWith(OLD, NEW)
      expect(vi.mocked(commitProject).mock.calls.map((c) => c[0])).toEqual([NEW])
      expect(disk.calls.find((c) => c.cmd === 'folder_adopt_gifs')?.args).toEqual({ root: 'E:/old/Party', ids: ['gif1'] })
      expect(store.projectMeta).toMatchObject({ projectId: 'old', folderSync: true, embedAudio: false, embedGifs: false })
      expect(store.dirty).toBe(false)
    })

    it('links the sounds, but copies one that was only inside the file', async () => {
      const disk = fakeFolder()
      const store = boot()
      oldProject()
      const project = await vi.mocked(loadProject)(OLD)
      project.config.files.push(sound('/gone/b.wav', { id: 's2', name: 'B', tabs: ['All', 'Memes'] }))
      vi.mocked(extractProjectMedia).mockResolvedValueOnce([{ soundId: 's2', path: '/unpacked/b.wav' }])
      await store.openProject(OLD, { saveTo: { target: NEW, link: true } })
      expect(disk.ops.filter((o) => o.op === 'copyFile').map((o) => o.from)).toEqual(['/unpacked/b.wav'])
      expect(store.configFile.files.map((f) => f.path)).toEqual(['/music/a.wav', 'E:/old/Party/sounds/Memes/b.wav'])
    })

    it.each([
      ['a stored sound cannot be unpacked', () => {
        vi.mocked(extractProjectMedia).mockRejectedValueOnce(new Error('disk full'))
      }],
      ['the project file cannot be copied', () => {
        vi.mocked(copyProject).mockRejectedValueOnce(new Error('disk full'))
      }],
      ['the new project cannot be written', () => {
        vi.mocked(commitProject).mockRejectedValueOnce(new Error('disk full'))
      }],
    ])('keeps the open project and leaves no folder behind when %s', async (_what, fail) => {
      const disk = fakeFolder()
      const store = bootOld()
      const board = JSON.stringify(store.configFile)
      oldProject()
      fail()
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
      await expect(store.openProject(OLD, { saveTo: { target: NEW, link: false } })).rejects.toThrow('disk full')
      quiet.mockRestore()
      expect(store.currentProjectPath).toBe('C:/board/project.sninja')
      expect(JSON.stringify(store.configFile)).toBe(board)
      expect(store.folderRoot).toBeNull()
      const removed = disk.calls.filter((c) => c.cmd === 'delete_dir_abs').map((c) => c.args.path)
      // Nothing to take away before anything was made.
      expect(removed.every((p) => p === 'E:/old/Party')).toBe(true)
      if (disk.calls.some((c) => c.cmd === 'folder_init')) expect(removed).toHaveLength(1)
    })

    it('stops when the user cancels the copying', async () => {
      const disk = fakeFolder()
      const store = bootOld()
      oldProject()
      const stop = onCopyProgress((progress) => { if (progress) cancelCopy() })
      const failure = await store.openProject(OLD, { saveTo: { target: NEW, link: false } }).catch((e: unknown) => e)
      stop()
      expect(isCopyCancelled(failure)).toBe(true)
      expect(store.currentProjectPath).toBe('C:/board/project.sninja')
      expect(disk.calls.filter((c) => c.cmd === 'delete_dir_abs').map((c) => c.args.path)).toEqual(['E:/old/Party'])
      expect(commitProject).not.toHaveBeenCalled()
    })

    it('never goes into a folder that holds something', async () => {
      const disk = fakeFolder()
      const inner = vi.mocked(invoke).getMockImplementation()!
      vi.mocked(invoke).mockImplementation(async (cmd: string, args?: unknown) =>
        cmd === 'folder_estimate' ? { taken: true } : inner(cmd, args as never))
      const store = bootOld()
      oldProject()
      await expect(store.openProject(OLD, { saveTo: { target: NEW, link: false } })).rejects.toThrow('projectFolder.taken')
      await expect(store.saveAs(NEW, undefined, { toFolder: { link: false } })).rejects.toThrow('projectFolder.taken')
      // It is not this app's to delete.
      expect(disk.calls.some((c) => c.cmd === 'delete_dir_abs' || c.cmd === 'folder_init')).toBe(false)
      expect(store.currentProjectPath).toBe('C:/board/project.sninja')
    })
  })

  it('removes the folder it made when Save As fails', async () => {
    const disk = fakeFolder()
    const store = bootOld()
    vi.mocked(commitProject).mockRejectedValueOnce(new Error('disk full'))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(store.saveAs('D:/new/project.sninja', undefined, { toFolder: { link: false } })).rejects.toThrow('disk full')
    quiet.mockRestore()
    expect(disk.calls.filter((c) => c.cmd === 'delete_dir_abs').map((c) => c.args.path)).toEqual(['D:/new'])
    expect(store.configFile.files[0]?.path).toBe('/music/a.wav')
    expect(store.currentProjectPath).toBe('C:/board/project.sninja')
  })

  it('makes a folder project of an imported board, its sounds linked', async () => {
    const disk = fakeFolder()
    const store = boot()
    const board = { ...emptyConfig(), tabList: [{ name: 'Memes' }], files: [sound('/music/a.wav', { tabs: ['All', 'Memes'] })] }
    await store.importConfig(board, 'D:/Default/project.sninja', { folder: { link: true } })
    expect(store.folderRoot).toBe('D:/Default')
    expect(disk.ops.some((o) => o.op === 'writeLink' && o.target === '/music/a.wav')).toBe(true)
    expect(disk.ops.some((o) => o.op === 'copyFile')).toBe(false)
    expect(savedBoard().files[0]?.path).toBe('/music/a.wav')
  })

  it('stays what it was when the converted project cannot be written', async () => {
    fakeFolder()
    const store = bootOld()
    vi.mocked(commitProject).mockRejectedValueOnce(new Error('disk full'))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(
      store.saveAs('C:/board/project.sninja', undefined, { toFolder: { link: false } }),
    ).rejects.toThrow('disk full')
    quiet.mockRestore()

    expect(store.folderRoot).toBeNull()
    expect(store.projectMeta).toMatchObject({ folderSync: false, embedAudio: true, embedGifs: true })
    expect(store.configFile.files[0]?.path).toBe('/music/a.wav')
  })
})
