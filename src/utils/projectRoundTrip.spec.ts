/**
 * Save → load against a real SQLite engine (node:sqlite), through the same
 * `project_stat` / `project_query` / `project_commit` contract the Rust side
 * implements, including the file stamp a save is checked against.
 * Skipped on Node builds that ship without node:sqlite.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const backend = vi.hoisted(() => {
  type Sqlite = {
    exec(sql: string): void
    prepare(sql: string): { all(...p: unknown[]): unknown[]; run(...p: unknown[]): unknown }
  }
  type NodeProcess = {
    getBuiltinModule?: (id: string) => { DatabaseSync: new (path: string) => Sqlite } | undefined
  }
  const mod = (globalThis as unknown as { process?: NodeProcess }).process?.getBuiltinModule?.('node:sqlite')
  /** One project file: its database and the two header fields of its stamp. */
  type File = { db: Sqlite; changeCounter: number; saveId: number }
  type Stamp = { size: number; mtimeMs: number; changeCounter: number; saveId: number }
  const files = new Map<string, File>()
  const state = {
    /** Commits that went through, over all files. */
    commits: 0,
    /** Runs before every query, to change a file while it is being read. */
    beforeQuery: null as (() => void) | null,
  }

  const create = (path: string): File => {
    let file = files.get(path)
    if (!file) files.set(path, (file = { db: new mod!.DatabaseSync(':memory:'), changeCounter: 0, saveId: 0 }))
    return file
  }

  const existing = (path: string): File => {
    const file = files.get(path)
    if (!file) throw new Error(`Project not found: ${path}`)
    return file
  }

  const tableCount = (file: File): number =>
    (file.db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'table'").all()[0] as { c: number }).c

  const stampOf = (file: File): Stamp =>
    ({ size: 4096, mtimeMs: 0, changeCounter: file.changeCounter, saveId: file.saveId })

  const sameContent = (a: Stamp, b: Stamp) =>
    a.size === b.size && a.changeCounter === b.changeCounter && a.saveId === b.saveId

  /** A write by another program: the change counter moves, the save id stays. */
  const foreignWrite = (path: string, sql: string) => {
    const file = create(path)
    file.db.exec(sql)
    file.changeCounter++
  }

  /** `$N` placeholders → anonymous `?` in order of appearance. */
  const expand = (sql: string, params: unknown[] = []) => {
    const args: unknown[] = []
    const text = sql.replace(/\$(\d+)/g, (_m, n: string) => {
      const v = params[Number(n) - 1]
      args.push(typeof v === 'boolean' ? Number(v) : v ?? null)
      return '?'
    })
    return { text, args }
  }

  type Stmt = { sql: string; params?: unknown[]; tolerant?: boolean }

  const invoke = async (cmd: string, a: Record<string, unknown>): Promise<unknown> => {
    if (cmd === 'project_stat') {
      const file = files.get(a.path as string)
      return file ? { exists: true, size: 4096, stamp: stampOf(file) } : { exists: false, size: 0, stamp: null }
    }
    if (cmd === 'project_restore_backup') {
      // The backup takes the file's place. Its stamp is left as it was here:
      // the worst case, a backup that looks like the file this session saved.
      const file = existing(a.path as string)
      return { damagedPath: `${a.path as string}.damaged-1`, stamp: stampOf(file) }
    }
    if (cmd === 'project_query') {
      state.beforeQuery?.()
      const { text, args } = expand(a.sql as string, a.params as unknown[])
      return existing(a.path as string).db.prepare(text).all(...args).map((row) => ({ ...(row as object) }))
    }
    if (cmd === 'project_commit') {
      const options = a.options as { expectedStamp?: Stamp | null; expectNew?: boolean } | undefined
      const expected = options?.expectedStamp
      const before = files.get(a.path as string)
      if (expected && !(before && sameContent(expected, stampOf(before)))) {
        throw new Error('PROJECT_CHANGED: the project file was changed by another program')
      }
      if (options?.expectNew && before && tableCount(before) > 0) {
        throw new Error('PROJECT_CHANGED: the project file was changed by another program')
      }
      const file = create(a.path as string)
      const db = file.db
      db.exec('BEGIN')
      try {
        for (const stmt of a.statements as Stmt[]) {
          const { text, args } = expand(stmt.sql, stmt.params)
          try {
            db.prepare(text).run(...args)
          } catch (e) {
            if (!stmt.tolerant) throw e
          }
        }
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
      file.changeCounter++
      file.saveId = state.commits + 1000
      state.commits++
      return {
        embeddedAudio: 0, embeddedBytes: 0, missingAudio: [], oversizedAudio: [],
        backupWritten: false, backup: 'notRequested', backupError: null,
        stamp: stampOf(file),
      }
    }
    throw new Error(`unexpected command ${cmd}`)
  }

  return { available: !!mod, files, state, create, existing, foreignWrite, invoke }
})

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (cmd: string, args: Record<string, unknown>) => backend.invoke(cmd, args),
  convertFileSrc: (p: string) => p,
}))

import {
  adoptLoadedProject,
  commitProject,
  emptyConfig,
  expectNewProject,
  forgetProject,
  isProjectChanged,
  loadHistory,
  loadLatestSnapshot,
  loadMeta,
  loadProject,
  PROJECT_FORMAT_VERSION,
  readProject,
  restoreProjectBackup,
  saveConfig,
  saveHistory,
  saveMeta,
  saveSnapshot,
  withProjectDb,
  type ProjectConfig,
  type SoundFile,
} from '~/utils/db'
import { fileType } from '~/utils/boardFilter'
import { applyBoardLayout, captureBoardLayout, setSoundSpotOnTab } from '~/utils/boardLayout'

const PATH = '/board/project.sninja'

function sound(path: string, extra: Partial<SoundFile> = {}): SoundFile {
  return {
    name: path.replace(/^.*\//, '').replace(/\.wav$/, ''),
    id: '',
    volume: 1,
    tabs: ['All'],
    active: false,
    index: 0,
    tabIndexes: {},
    tagIds: [],
    looping: false,
    ...extra,
    path,
  }
}

/**
 * All:    kick | [Drums] snare hat | [Voices] hello
 * Lolli:  [Pink] hello snare
 */
function board(): ProjectConfig {
  const config = emptyConfig()
  config.settings.theme = 'soundninja'
  config.settings.perSoundVolumeV1 = true
  config.settings.soundHotkeys = [{ id: 'h1', soundId: 'snare001', combo: 'Ctrl+1' }]
  config.settings.soundMidi = [{ soundId: 'snare001', kind: 'note', channel: 10, number: 38 }]
  config.tabList = [{ name: 'Lolli', color: '#ff00aa', buttonAlign: 'center' }, { name: 'Empty' }]
  config.tags = [{ id: 'tagdrums', name: 'Drums', color: '#112233' }]
  config.files = [
    sound('/board/kick.wav', { id: 'kick0001', color: '{"bg":"#ff0000"}', volume: 0.5, addedAt: 11, fileSize: 22, durationSecs: 1.5 }),
    sound('/board/snare.wav', { id: 'snare001', tabs: ['All', 'Lolli'], tagIds: ['tagdrums'], looping: true }),
    sound('/board/hat.wav', { id: 'hat00001', gifId: 'abc123', gifPosX: 10, gifPosY: 90 }),
    sound('/board/hello.wav', { id: 'hello001', tabs: ['All', 'Lolli'], name: 'Hello there' }),
  ]
  config.settings.freePlacement = true
  config.settings.fitButtonWidth = true
  config.separators = [
    { id: 'gDrums', tab: 'All', position: 0, name: 'Drums', borderColor: '#aa0000', nameColor: '#00aa00', bgColor: '#0000aa', buttonAlign: 'right', width: 4, height: 22.5, collapsed: true },
    { id: 'gVoices', tab: 'All', position: 0, name: 'Voices' },
    { id: 'gPink', tab: 'Lolli', position: 0, name: 'Pink' },
  ]
  applyBoardLayout(config, 'All', {
    orphans: ['/board/kick.wav'],
    groups: [
      { id: 'gDrums', paths: ['/board/snare.wav', '/board/hat.wav'] },
      { id: 'gVoices', paths: ['/board/hello.wav'] },
    ],
  })
  applyBoardLayout(config, 'Lolli', {
    orphans: [],
    groups: [{ id: 'gPink', paths: ['/board/hello.wav', '/board/snare.wav'] }],
  })
  setSoundSpotOnTab(config.files[1]!, 'All', { x: 0, y: 12.25 })
  setSoundSpotOnTab(config.files[1]!, 'Lolli', { x: 30, y: 0 })
  return config
}

async function save(config: ProjectConfig) {
  await commitProject(PATH, (d) => saveConfig(d, config, { appVersion: '9.9.9' }))
}

/**
 * Loads the project and makes it the one being worked on, as opening it in
 * the app does: later saves are checked against the file as it was read.
 */
async function open(path: string, opts: { create?: boolean } = {}) {
  const loaded = await loadProject(path, opts)
  adoptLoadedProject(path, loaded)
  return loaded
}

/** Changes the file behind the app's back, as another program would. */
function exec(sql: string) {
  backend.foreignWrite(PATH, sql)
}

/** A project as a very early build wrote it: two tables, few columns. */
function writeEarlyFile() {
  exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)')
  exec('CREATE TABLE sounds (path TEXT PRIMARY KEY, name TEXT, volume REAL, color TEXT, global_index INTEGER, active INTEGER)')
  exec("INSERT INTO settings (key, value) VALUES ('theme', 'soundninja')")
  exec(`INSERT INTO sounds (path, name, volume, color, global_index, active) VALUES
    ('/board/a.wav', 'A', 0.8, NULL, 0, 0),
    ('/board/b.wav', 'B', 1, NULL, 1, 1)`)
}

function tables(): string[] {
  return backend.existing(PATH).db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((row) => (row as { name: string }).name)
}

describe.skipIf(!backend.available)('project file round trip', () => {
  beforeEach(() => {
    backend.files.clear()
    backend.state.commits = 0
    backend.state.beforeQuery = null
    forgetProject(PATH)
  })

  it('keeps tabs, groups, order, colors, names, tags and per-sound settings', async () => {
    const before = board()
    await save(before)
    const { config, formatVersion, marker } = await open(PATH)

    expect(formatVersion).toBe(PROJECT_FORMAT_VERSION)
    expect(marker).toBe(4)
    expect(config.tabList).toEqual(before.tabList)
    expect(config.tags).toEqual(before.tags)
    expect(config.settings.soundHotkeys).toEqual(before.settings.soundHotkeys)
    expect(config.settings.soundMidi).toEqual(before.settings.soundMidi)
    for (const tab of ['All', 'Lolli', 'Empty']) {
      expect(captureBoardLayout(config, tab)).toEqual(captureBoardLayout(before, tab))
    }
    const sep = config.separators.find((s) => s.id === 'gDrums')
    expect(sep).toMatchObject({ name: 'Drums', borderColor: '#aa0000', nameColor: '#00aa00', bgColor: '#0000aa', buttonAlign: 'right', width: 4, height: 22.5, collapsed: true })

    const byPath = new Map(config.files.map((f) => [f.path, f]))
    expect(byPath.get('/board/kick.wav')).toMatchObject({
      id: 'kick0001', color: '{"bg":"#ff0000"}', volume: 0.5, addedAt: 11, fileSize: 22, durationSecs: 1.5,
    })
    expect(byPath.get('/board/snare.wav')).toMatchObject({ tabs: ['All', 'Lolli'], tagIds: ['tagdrums'], looping: true })
    expect(byPath.get('/board/snare.wav')?.tabSpots).toEqual({ All: { x: 0, y: 12.25 }, Lolli: { x: 30, y: 0 } })
    expect(byPath.get('/board/hat.wav')?.tabSpots).toBeUndefined()
    expect(config.settings).toMatchObject({ freePlacement: true, fitButtonWidth: true })
    expect(byPath.get('/board/hat.wav')).toMatchObject({ gifId: 'abc123', gifPosX: 10, gifPosY: 90 })
    expect(byPath.get('/board/hello.wav')?.name).toBe('Hello there')
  })

  it('is stable: saving what was loaded changes nothing', async () => {
    await save(board())
    const first = (await open(PATH)).config
    await save(first)
    const second = (await open(PATH)).config
    expect(second).toEqual(first)
  })

  it('keeps every sound in its group when all stored positions collide', async () => {
    const before = board()
    await save(before)
    exec('UPDATE sounds SET global_index = 0')
    exec('UPDATE sound_tabs SET tab_index = 0')
    exec('UPDATE separators SET position = 0')
    const { config } = await open(PATH)
    const groups = (tab: string, c: ProjectConfig) =>
      captureBoardLayout(c, tab).groups.map((g) => [g.id, [...g.paths].sort()])
    expect(captureBoardLayout(config, 'All').orphans).toEqual(['/board/kick.wav'])
    expect(groups('All', config)).toEqual(groups('All', before))
    expect(groups('Lolli', config)).toEqual(groups('Lolli', before))
  })

  it('leaves the file untouched when any statement of a save fails', async () => {
    await save(board())
    await expect(
      commitProject(PATH, async (d) => {
        await saveConfig(d, emptyConfig(), { allowEmpty: true })
        await d.execute('INSERT INTO no_such_table (x) VALUES (1)')
      }),
    ).rejects.toThrow()
    const { config } = await open(PATH)
    expect(config.files).toHaveLength(4)
    expect(config.separators).toHaveLength(3)
    expect(config.tabList.map((t) => t.name)).toEqual(['Lolli', 'Empty'])
  })

  it('writes nothing when building the save throws', async () => {
    await save(board())
    await expect(
      commitProject(PATH, async (d) => {
        await d.execute('DELETE FROM sounds')
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    expect((await open(PATH)).config.files).toHaveLength(4)
  })

  it('reads a file written by an older build by position and reports no format version', async () => {
    await save(emptyConfig()) // creates the tables
    exec('DELETE FROM settings')
    exec("INSERT INTO settings (key, value) VALUES ('theme', 'soundninja'), ('soundCount', '3')")
    exec("INSERT INTO tabs (name, color, position) VALUES ('Lolli', NULL, 0)")
    exec(`INSERT INTO sounds (path, name, volume, global_index, active, sound_id) VALUES
      ('C:\\board\\a.wav', 'A', 1, 0, 1, 'aaaaaaaa'),
      ('C:\\board\\b.wav', 'B', 1, 2, 0, 'bbbbbbbb'),
      ('C:\\board\\c.wav', 'C', 1, 3, 0, 'cccccccc')`)
    exec(`INSERT INTO sound_tabs (sound_path, tab, tab_index) VALUES
      ('C:\\board\\a.wav', 'All', 0), ('C:\\board\\b.wav', 'All', 2), ('C:\\board\\c.wav', 'All', 3),
      ('C:\\board\\b.wav', 'Lolli', 0), ('C:\\board\\b.wav', 'Lolli', 0)`)
    exec("INSERT INTO separators (id, tab, position, name) VALUES ('g1', 'All', 1, 'Old group')")

    const { config, formatVersion } = await open(PATH)
    expect(formatVersion).toBeNull()
    expect(captureBoardLayout(config, 'All')).toEqual({
      orphans: ['C:\\board\\a.wav'],
      groups: [{ id: 'g1', paths: ['C:\\board\\b.wav', 'C:\\board\\c.wav'] }],
    })
    // A duplicated sound_tabs row must not list the tab twice.
    expect(config.files.find((f) => f.name === 'B')?.tabs).toEqual(['All', 'Lolli'])
    // "Playing" is never restored from disk.
    expect(config.files.every((f) => f.active === false)).toBe(true)
  })

  it('trusts positions again after an older build rewrote a new-format file', async () => {
    await save(board())
    // An older build rewrites `settings` (dropping formatVersion) and
    // `sound_tabs` (without group_id), and moves "kick" into the Drums group.
    exec("DELETE FROM settings WHERE key = 'formatVersion'")
    exec('UPDATE sound_tabs SET group_id = NULL')
    exec("UPDATE separators SET position = 0 WHERE id = 'gDrums'")
    exec("UPDATE sounds SET global_index = 1 WHERE path = '/board/kick.wav'")
    exec("UPDATE sounds SET global_index = 2 WHERE path = '/board/snare.wav'")
    exec("UPDATE sounds SET global_index = 3 WHERE path = '/board/hat.wav'")
    const { config, formatVersion } = await open(PATH)
    expect(formatVersion).toBeNull()
    const layout = captureBoardLayout(config, 'All')
    expect(layout.orphans).toEqual([])
    expect(layout.groups[0]).toEqual({ id: 'gDrums', paths: ['/board/kick.wav', '/board/snare.wav', '/board/hat.wav'] })
  })

  it('carries settings of a newer build through load and save', async () => {
    await save(board())
    exec("INSERT INTO settings (key, value) VALUES ('futureFeature', 'on')")
    const { config } = await open(PATH)
    expect(config.extraSettings).toEqual({ futureFeature: 'on' })
    await save(config)
    const rows = await withProjectDb(PATH, (d) =>
      d.select<{ value: string }[]>("SELECT value FROM settings WHERE key = 'futureFeature'"))
    expect(rows).toEqual([{ value: 'on' }])
  })

  it('drops a tag filter that names tags which no longer exist', async () => {
    const config = board()
    config.settings.selectedTagIds = ['tagdrums', 'ghost']
    await save(config)
    exec("DELETE FROM tags WHERE id = 'tagdrums'")
    const loaded = (await open(PATH)).config
    // Otherwise every tab would render empty.
    expect(loaded.settings.selectedTagIds).toEqual([])
    expect(loaded.files.every((f) => (f.tagIds ?? []).length === 0)).toBe(true)
  })

  it('keeps the file type filter, but not for a type no sound has', async () => {
    const config = board()
    const type = fileType(config.files[0]!.path)
    config.settings.selectedFileTypes = [type, 'xyz']
    await save(config)
    expect((await open(PATH)).config.settings.selectedFileTypes).toEqual([type])
  })

  it('stores project options and keeps them when an older build rewrites the board', async () => {
    await commitProject(PATH, async (d) => {
      await saveConfig(d, board())
      await saveMeta(d, { projectId: 'pid-1', embedAudio: true, embedGifs: false, saveOptionsSet: true, folderSync: false })
    })
    exec('DELETE FROM settings')
    const meta = await withProjectDb(PATH, (d) => loadMeta(d))
    expect(meta).toEqual({ projectId: 'pid-1', embedAudio: true, embedGifs: false, saveOptionsSet: true, folderSync: false })
  })

  it('persists undo and redo stacks and only sends new entries again', async () => {
    const a = { ...board(), _hid: 1 }
    const b = { ...board(), _hid: 2 }
    b.files[0]!.name = 'Renamed'
    const c = { ...emptyConfig(), _hid: 3 }

    let stored = new Map<number, number>()
    await commitProject(PATH, async (d) => {
      stored = await saveHistory(d, [a, b], [c], stored)
    })
    expect([...stored.keys()].sort()).toEqual([1, 2, 3])

    const loaded = await withProjectDb(PATH, (d) => loadHistory(d))
    expect(loaded.undo.map((s) => s._hid)).toEqual([1, 2])
    expect(loaded.redo.map((s) => s._hid)).toEqual([3])
    expect(loaded.undo[1]?.files[0]?.name).toBe('Renamed')

    // Undo once: entry 2 leaves the undo stack, a new entry 4 lands on redo.
    const d4 = { ...board(), _hid: 4 }
    const sent: string[] = []
    await commitProject(PATH, async (d) => {
      const spy = { select: d.select.bind(d), execute: async (sql: string, p?: unknown[]) => { sent.push(sql); return d.execute(sql, p) } }
      stored = await saveHistory(spy, [a], [c, d4], stored)
    })
    expect(sent.filter((s) => s.startsWith('INSERT'))).toHaveLength(1)
    const after = await withProjectDb(PATH, (d) => loadHistory(d))
    expect(after.undo.map((s) => s._hid)).toEqual([1])
    expect(after.redo.map((s) => s._hid)).toEqual([3, 4])
  })

  it('keeps recovery snapshots and returns the newest one that has sounds', async () => {
    await commitProject(PATH, async (d) => {
      await saveSnapshot(d, board(), 'session', '1.0.0')
      await saveSnapshot(d, emptyConfig(), 'session', '1.0.0')
    })
    const snap = await withProjectDb(PATH, (d) => loadLatestSnapshot(d))
    expect(snap?.files).toHaveLength(4)
    expect(captureBoardLayout(snap!, 'All').groups.map((g) => g.id)).toEqual(['gDrums', 'gVoices'])

    for (let i = 0; i < 8; i++) {
      await commitProject(PATH, (d) => saveSnapshot(d, board(), 'session'))
    }
    const rows = await withProjectDb(PATH, (d) => d.select<{ c: number }[]>('SELECT COUNT(*) AS c FROM snapshots'))
    expect(rows[0]?.c).toBe(5)
  })
})

describe.skipIf(!backend.available)('project file: reading never writes', () => {
  beforeEach(() => {
    backend.files.clear()
    backend.state.commits = 0
    backend.state.beforeQuery = null
    forgetProject(PATH)
  })

  it('loads the path of a project being created as new, and creates no file', async () => {
    const loaded = await open(PATH, { create: true })
    expect(loaded.isNew).toBe(true)
    expect(loaded.marker).toBe(0)
    expect(loaded.config.files).toEqual([])
    expect(backend.files.has(PATH)).toBe(false)
  })

  it('refuses to load a missing file that nobody asked to create', async () => {
    await expect(loadProject(PATH)).rejects.toThrow('Project not found')
    expect(backend.files.has(PATH)).toBe(false)
  })

  it('creates a new project with its first save, sounds or not', async () => {
    const { config } = await open(PATH, { create: true })
    // No `allowEmpty`: the guard against wiping a board finds no file to protect.
    await save(config)
    expect(backend.state.commits).toBe(1)
    const again = await open(PATH)
    expect(again.isNew).toBe(false)
    expect(again.formatVersion).toBe(PROJECT_FORMAT_VERSION)
    await save(again.config)
  })

  it('does not write an empty board over a project that was only out of reach while loading', async () => {
    await save(board())
    // The file is gone for a moment (a sync tool is replacing it) while a
    // caller that may create projects loads the path.
    const real = backend.files.get(PATH)!
    backend.files.delete(PATH)
    forgetProject(PATH)
    const { config, isNew } = await open(PATH, { create: true })
    expect(isNew).toBe(true)
    backend.files.set(PATH, real)

    const refused = await commitProject(PATH, (d) => saveConfig(d, config, { allowEmpty: true }))
      .catch((e: unknown) => e)
    expect(isProjectChanged(refused)).toBe(true)
    expect((await open(PATH)).config.files).toHaveLength(4)
  })

  it('treats a file without any table as new', async () => {
    backend.create(PATH)
    const loaded = await open(PATH)
    expect(loaded.isNew).toBe(true)
    expect(backend.state.commits).toBe(0)
  })

  it('leaves the file exactly as it was after loading it', async () => {
    await save(board())
    forgetProject(PATH) // as a new session would find it
    const stamp = { ...backend.existing(PATH) }
    await open(PATH)
    await readProject(PATH, (d) => loadLatestSnapshot(d))
    expect(backend.state.commits).toBe(1)
    expect(backend.existing(PATH)).toMatchObject({ changeCounter: stamp.changeCounter, saveId: stamp.saveId })
  })

  it('refuses writes through read-only access', async () => {
    await save(board())
    await expect(readProject(PATH, (d) => d.execute('DELETE FROM sounds'))).rejects.toThrow('read-only')
    expect((await open(PATH)).config.files).toHaveLength(4)
  })

  it('reads a file that lacks most tables and columns', async () => {
    writeEarlyFile()
    const loaded = await open(PATH)
    expect(loaded.isNew).toBe(false)
    expect(loaded.formatVersion).toBeNull()
    expect(loaded.config.files.map((f) => [f.name, f.volume])).toEqual([['A', 0.8], ['B', 1]])
    expect(loaded.config.tabList).toEqual([])
    expect(loaded.config.separators).toEqual([])
    expect(loaded.config.tags).toEqual([])
    expect(loaded.history).toEqual({ undo: [], redo: [], sizes: new Map() })
    expect(loaded.meta.projectId).toBe('')
    expect(await readProject(PATH, (d) => loadLatestSnapshot(d))).toBeNull()
    expect(tables()).toEqual(['settings', 'sounds'])
    expect(backend.state.commits).toBe(0)
  })

  it('brings an old file up to date in the one commit of its first save', async () => {
    writeEarlyFile()
    const { config } = await open(PATH)
    await commitProject(PATH, async (d) => {
      await saveConfig(d, config, { appVersion: '9.9.9' })
      await saveMeta(d, { projectId: 'pid-1', embedAudio: false, embedGifs: true, saveOptionsSet: true, folderSync: false })
      await saveSnapshot(d, config, 'session', '9.9.9')
    })
    expect(backend.state.commits).toBe(1)
    const again = await open(PATH)
    expect(again.formatVersion).toBe(PROJECT_FORMAT_VERSION)
    expect(again.config.files.map((f) => f.name)).toEqual(['A', 'B'])
    expect(again.meta.projectId).toBe('pid-1')
  })

  it('leaves an old file as it was when its first save fails, and upgrades it with the next', async () => {
    writeEarlyFile()
    const { config } = await open(PATH)
    await expect(
      commitProject(PATH, async (d) => {
        await saveConfig(d, config, { appVersion: '9.9.9' })
        await d.execute('INSERT INTO no_such_table (x) VALUES (1)')
      }),
    ).rejects.toThrow()
    expect(tables()).toEqual(['settings', 'sounds'])
    expect((await open(PATH)).config.files.map((f) => f.name)).toEqual(['A', 'B'])

    await save(config)
    expect(tables()).toContain('history')
    expect((await open(PATH)).formatVersion).toBe(PROJECT_FORMAT_VERSION)
  })
})

describe.skipIf(!backend.available)('project file: changes made elsewhere', () => {
  beforeEach(() => {
    backend.files.clear()
    backend.state.commits = 0
    backend.state.beforeQuery = null
    forgetProject(PATH)
  })

  const kickName = async () =>
    (await open(PATH)).config.files.find((f) => f.path === '/board/kick.wav')?.name

  it('refuses to save over a change made by another program, until told to', async () => {
    const mine = board()
    await save(mine)
    exec("UPDATE sounds SET name = 'Theirs' WHERE path = '/board/kick.wav'")

    const refused = await save(mine).catch((e: unknown) => e)
    expect(isProjectChanged(refused)).toBe(true)
    expect(backend.state.commits).toBe(1)
    // The refusal changes nothing: asking again is refused again.
    expect(isProjectChanged(await save(mine).catch((e: unknown) => e))).toBe(true)

    await commitProject(PATH, (d) => saveConfig(d, mine, { appVersion: '9.9.9' }), { force: true })
    expect(await kickName()).toBe('kick')
    // The file is ours again: later saves need no force.
    await save(mine)
    expect(backend.state.commits).toBe(3)
  })

  it('accepts the other version once it has been loaded', async () => {
    await save(board())
    exec("UPDATE sounds SET name = 'Theirs' WHERE path = '/board/kick.wav'")
    const { config } = await open(PATH)
    expect(config.files.find((f) => f.path === '/board/kick.wav')?.name).toBe('Theirs')
    await save(config)
    expect(await kickName()).toBe('Theirs')
  })

  it('adds missing tables again when it overwrites a file someone replaced', async () => {
    const mine = board()
    await save(mine)
    // Another program put an early-format file in its place.
    backend.files.delete(PATH)
    writeEarlyFile()
    expect(isProjectChanged(await save(mine).catch((e: unknown) => e))).toBe(true)
    await commitProject(PATH, (d) => saveConfig(d, mine, { appVersion: '9.9.9' }), { force: true })
    expect((await open(PATH)).config.files).toHaveLength(4)
  })

  it('saves a replaced file after it was loaded again, tables included', async () => {
    await save(board())
    backend.files.delete(PATH)
    writeEarlyFile()
    const { config } = await open(PATH)
    await save(config)
    expect(tables()).toContain('history')
    expect((await open(PATH)).config.files.map((f) => f.name)).toEqual(['A', 'B'])
  })

  it('starts a load over when the file changes while it is being read', async () => {
    await save(board())
    let pending = true
    backend.state.beforeQuery = () => {
      if (!pending) return
      pending = false
      exec("UPDATE sounds SET name = 'Late' WHERE path = '/board/kick.wav'")
    }
    const { config } = await open(PATH)
    expect(config.files.find((f) => f.path === '/board/kick.wav')?.name).toBe('Late')
    // What was read is what a save is checked against.
    await save(config)
  })

  it('does not accept the other version by merely reading it', async () => {
    const mine = board()
    await save(mine)
    exec("UPDATE sounds SET name = 'Theirs' WHERE path = '/board/kick.wav'")
    // Read, but not opened: an open that was called off, a look at the file.
    const seen = await loadProject(PATH)
    expect(seen.config.files.find((f) => f.path === '/board/kick.wav')?.name).toBe('Theirs')
    expect(isProjectChanged(await save(mine).catch((e: unknown) => e))).toBe(true)
    expect(await kickName()).toBe('Theirs')
  })

  it('refuses to save over a restored backup until the project was loaded again', async () => {
    const mine = board()
    await save(mine)
    await restoreProjectBackup(PATH)
    // What is in memory describes the file that was replaced.
    expect(isProjectChanged(await save(mine).catch((e: unknown) => e))).toBe(true)
    expect(isProjectChanged(await save(mine).catch((e: unknown) => e))).toBe(true)
    const { config } = await open(PATH)
    await save(config)
  })

  it('clears the recovery copies of a file it writes a board into from scratch', async () => {
    const theirs = board()
    await save(theirs)
    await withProjectDb(PATH, (d) => saveSnapshot(d, theirs, 'session', '9.9.9'))
    expect(await readProject(PATH, (d) => loadLatestSnapshot(d))).not.toBeNull()

    // Save As onto that file, with nothing to copy: the board is written
    // from memory, as the store does it.
    const mine = emptyConfig()
    mine.files = [sound('/board/mine.wav', { id: 'mine0001' })]
    forgetProject(PATH)
    await commitProject(PATH, async (d) => {
      await d.execute('DELETE FROM snapshots')
      await saveConfig(d, mine, { appVersion: '9.9.9' })
    })
    expect(await readProject(PATH, (d) => loadLatestSnapshot(d))).toBeNull()
    expect((await loadProject(PATH)).config.files.map((f) => f.path)).toEqual(['/board/mine.wav'])
  })

  it('writes a board from scratch into a file without tables and into one of an early build', async () => {
    const mine = emptyConfig()
    mine.files = [sound('/board/mine.wav', { id: 'mine0001' })]
    const fromScratch = () => commitProject(PATH, async (d) => {
      await d.execute('DELETE FROM snapshots')
      await saveConfig(d, mine, { appVersion: '9.9.9' })
    })

    // No file: the tables are made in the same commit.
    expectNewProject(PATH)
    await fromScratch()
    expect((await loadProject(PATH)).config.files).toHaveLength(1)

    // A file that is there but empty, as a dialog or a sync tool leaves it.
    backend.files.delete(PATH)
    backend.create(PATH)
    expect(tables()).toEqual([])
    expectNewProject(PATH)
    await fromScratch()
    expect(tables()).toContain('snapshots')
    expect((await loadProject(PATH)).config.files).toHaveLength(1)

    backend.files.delete(PATH)
    writeEarlyFile()
    forgetProject(PATH)
    await fromScratch()
    expect(tables()).toContain('snapshots')
    expect((await loadProject(PATH)).config.files.map((f) => f.path)).toEqual(['/board/mine.wav'])
  })

  it('refuses to create a project where one already is', async () => {
    await save(board())
    const incoming = emptyConfig()
    incoming.files = [sound('/board/other.wav', { id: 'other001' })]
    expectNewProject(PATH)
    expect(isProjectChanged(await save(incoming).catch((e: unknown) => e))).toBe(true)
    expect((await open(PATH)).config.files).toHaveLength(4)
    // At a free path the same save creates the project, tables included.
    backend.files.delete(PATH)
    expectNewProject(PATH)
    await save(incoming)
    expect((await open(PATH)).config.files.map((f) => f.path)).toEqual(['/board/other.wav'])
  })

  it('gives up on a file that never stops changing', async () => {
    await save(board())
    backend.state.beforeQuery = () => exec("UPDATE sounds SET name = name || '.'")
    await expect(loadProject(PATH)).rejects.toThrow('keeps changing')
  })
})
