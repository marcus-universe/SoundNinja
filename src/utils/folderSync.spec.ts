import { beforeEach, describe, expect, it } from 'vitest'
import { emptyConfig, type ProjectConfig, type SoundFile } from '~/utils/db'
import {
  applyBoardLayout, captureBoardLayout, normalizeBoardIndexes, removeTabFrom, renameTabIn,
} from '~/utils/boardLayout'
import { folderName, tabFolders, type FolderOp, type FolderOpResult, type FolderScan } from '~/utils/folderLayout'
import {
  beginFolderSession, endFolderSession, linkOnImport, syncFolder,
  type FolderBackend, type SyncHost, type SyncReport,
} from '~/utils/folderSync'

const ROOT = '/p'
const SOUNDS = '/p/sounds'
const AUDIO = /\.(mp3|wav|ogg)$/i

const parent = (path: string) => path.replace(/\/[^/]*$/, '')
const base = (path: string) => path.replace(/^.*\//, '')

/**
 * A disk in memory that behaves like `foldersync.rs`: tabs and groups are
 * folders, a link is a file ending in `.snlink`, nothing is ever written
 * over, and a deleted sound goes to a trash keyed by the id of its button.
 */
class FakeDisk implements FolderBackend {
  dirs = new Set<string>([SOUNDS])
  files = new Map<string, number>()
  links = new Map<string, { target: string; folder: boolean }>()
  trash = new Map<string, { name: string; size: number }[]>()
  ops: FolderOp[] = []
  /** Folders that are linked but not there right now. */
  away = new Set<string>()
  failScan = false
  /** Links cannot be written right now. */
  failLinks = false

  file(path: string, size = 1) {
    this.mkdirs(parent(path))
    this.files.set(path, size)
  }

  mkdirs(dir: string) {
    for (let d = dir; d && d !== '/' && !this.dirs.has(d); d = parent(d)) this.dirs.add(d)
  }

  rmFile(path: string) {
    this.files.delete(path)
  }

  /** Moves a folder or a file, like a rename in a file manager. */
  mv(from: string, to: string) {
    this.mkdirs(parent(to))
    for (const map of [this.files, this.links] as Map<string, unknown>[]) {
      for (const [path, value] of [...map]) {
        if (path === from || path.startsWith(`${from}/`)) {
          map.delete(path)
          map.set(to + path.slice(from.length), value)
        }
      }
    }
    for (const dir of [...this.dirs]) {
      if (dir === from || dir.startsWith(`${from}/`)) {
        this.dirs.delete(dir)
        this.dirs.add(to + dir.slice(from.length))
      }
    }
  }

  private free(dir: string, name: string): string {
    const taken = (p: string) => this.files.has(p) || this.links.has(p) || this.dirs.has(p)
    if (!taken(`${dir}/${name}`)) return `${dir}/${name}`
    const link = name.endsWith('.snlink') ? '.snlink' : ''
    const plain = link ? name.slice(0, -link.length) : name
    const dot = plain.lastIndexOf('.')
    const [stem, ext] = dot > 0 ? [plain.slice(0, dot), plain.slice(dot)] : [plain, '']
    for (let n = 2; ; n++) {
      const candidate = `${dir}/${stem} (${n})${ext}${link}`
      if (!taken(candidate)) return candidate
    }
  }

  private slot(dir: string, name: string): { dir?: string; link?: string; target?: string } {
    if (this.dirs.has(`${dir}/${name}`)) return { dir: `${dir}/${name}` }
    const link = this.links.get(`${dir}/${name}.snlink`)
    if (link?.folder) return { link: `${dir}/${name}.snlink`, target: link.target }
    return {}
  }

  private resolve(rel: string, create: boolean): string {
    let cur = SOUNDS
    for (const part of rel.split('/').filter(Boolean)) {
      const slot = this.slot(cur, part)
      if (slot.dir) cur = slot.dir
      else if (slot.target) cur = slot.target
      else if (create) {
        cur = `${cur}/${part}`
        this.dirs.add(cur)
      } else throw new Error(`'${rel}' is not a folder of the project`)
    }
    return cur
  }

  private managed(path: string): boolean {
    const roots = [SOUNDS, ...[...this.links.values()].filter((l) => l.folder).map((l) => l.target)]
    return roots.some((r) => path.startsWith(`${r}/`))
  }

  async scan(root: string): Promise<FolderScan> {
    if (this.failScan || root !== ROOT) throw new Error('not a folder')
    const out: FolderScan = { soundsDir: SOUNDS, dirs: [], files: [] }
    const walk = (dir: string, rel: string, depth: number) => {
      const children = (map: Iterable<string>) => [...map].filter((p) => parent(p) === dir).sort()
      const folder = (abs: string, name: string, linked: boolean, missing: boolean) => {
        const own = depth < 2 ? (rel ? `${rel}/${name}` : name) : rel
        if (depth < 2) out.dirs.push({ rel: own, abs, linked, missing })
        if (!missing) walk(abs, own, depth + 1)
      }
      for (const d of children(this.dirs)) folder(d, base(d), false, false)
      for (const f of children(this.files.keys())) {
        if (AUDIO.test(f)) out.files.push({ dir: rel, path: f, link: false, missing: false, size: this.files.get(f)!, mtimeMs: 0 })
      }
      for (const l of children(this.links.keys())) {
        const link = this.links.get(l)!
        if (link.folder) {
          folder(link.target, base(l).replace(/\.snlink$/, ''), true, this.away.has(link.target))
        } else {
          const size = this.files.get(link.target)
          out.files.push({ dir: rel, path: link.target, link: true, missing: size == null, size: size ?? 0, mtimeMs: 0 })
        }
      }
    }
    walk(SOUNDS, '', 0)
    return out
  }

  async apply(_root: string, ops: FolderOp[]): Promise<FolderOpResult[]> {
    return ops.map((op) => {
      this.ops.push(op)
      try {
        return { ok: true, path: this.run(op), error: null }
      } catch (e) {
        return { ok: false, path: null, error: (e as Error).message }
      }
    })
  }

  private moveFile(from: string, dir: string): string {
    if (parent(from) === dir) return from
    const to = this.free(dir, base(from))
    this.files.set(to, this.files.get(from)!)
    this.files.delete(from)
    return to
  }

  private run(op: FolderOp): string | null {
    switch (op.op) {
      case 'makeDir':
        return this.resolve(op.dir, true)
      case 'renameDir': {
        const from = op.from.split('/')
        const to = op.to.split('/')
        const dir = this.resolve(from.slice(0, -1).join('/'), false)
        const [oldName, newName] = [from.at(-1)!, to.at(-1)!]
        const taken = this.slot(dir, newName)
        if (oldName.toLowerCase() !== newName.toLowerCase() && (taken.dir || taken.link)) throw new Error(`'${op.to}' is there already`)
        const slot = this.slot(dir, oldName)
        if (slot.dir) {
          this.mv(slot.dir, `${dir}/${newName}`)
          return `${dir}/${newName}`
        }
        if (slot.link) {
          this.links.set(`${dir}/${newName}.snlink`, this.links.get(slot.link)!)
          this.links.delete(slot.link)
          return slot.target!
        }
        throw new Error(`'${op.from}' is not a folder of the project`)
      }
      case 'removeDir': {
        const parts = op.dir.split('/')
        const dir = this.resolve(parts.slice(0, -1).join('/'), false)
        const slot = this.slot(dir, parts.at(-1)!)
        if (slot.link) this.links.delete(slot.link)
        else if (slot.dir) {
          const inside = (p: string) => p.startsWith(`${slot.dir}/`)
          const left = [...this.files.keys(), ...this.links.keys()].some(inside)
          if (left) this.mv(slot.dir, `${ROOT}/.trash/_folders/${base(slot.dir)}`)
          else for (const d of [...this.dirs]) if (d === slot.dir || inside(d)) this.dirs.delete(d)
        }
        return null
      }
      case 'moveFile':
        if (!this.managed(op.from) || !this.files.has(op.from)) throw new Error(`'${op.from}' is not part of the project`)
        return this.moveFile(op.from, this.resolve(op.dir, true))
      case 'copyFile': {
        if (!this.files.has(op.from)) throw new Error(`'${op.from}' is not a file`)
        const to = this.free(this.resolve(op.dir, true), base(op.from))
        this.files.set(to, this.files.get(op.from)!)
        return to
      }
      case 'restore': {
        const dir = this.resolve(op.dir, true)
        const all = this.trash.get(op.id) ?? []
        const wanted = all.find((f) => f.name === op.name) ?? (this.files.has(op.from) ? undefined : all.at(-1))
        if (wanted) {
          const to = this.free(dir, wanted.name)
          this.files.set(to, wanted.size)
          const left = all.filter((f) => f !== wanted)
          if (left.length) this.trash.set(op.id, left)
          else this.trash.delete(op.id)
          return to
        }
        if (!this.managed(op.from) || !this.files.has(op.from)) throw new Error(`'${op.from}' is gone`)
        return this.moveFile(op.from, dir)
      }
      case 'trash': {
        if (!this.managed(op.path)) throw new Error(`'${op.path}' is not part of the project`)
        const size = this.files.get(op.path)
        if (size == null) return null
        this.trash.set(op.id, [...(this.trash.get(op.id) ?? []), { name: base(op.path), size }])
        this.files.delete(op.path)
        return null
      }
      case 'writeLink': {
        if (this.failLinks) throw new Error('no links here')
        const dir = this.resolve(op.dir, true)
        for (const [at, link] of this.links) {
          if (parent(at) === dir && link.target === op.target) return at
        }
        const at = this.free(dir, `${op.name ?? base(op.target)}.snlink`)
        this.links.set(at, { target: op.target, folder: !!op.folder })
        return at
      }
      case 'removeLink': {
        let dir: string
        try { dir = this.resolve(op.dir, false) } catch { return null }
        for (const [at, link] of [...this.links]) {
          if (parent(at) === dir && link.target === op.target) this.links.delete(at)
        }
        return null
      }
    }
  }

  /** Everything below `sounds`, files and links, as paths relative to it. */
  tree(): string[] {
    return [...this.files.keys(), ...this.links.keys()]
      .filter((p) => p.startsWith(`${SOUNDS}/`))
      .map((p) => p.slice(SOUNDS.length + 1))
      .sort()
  }
}

let disk: FakeDisk
let board: ProjectConfig
let history: ProjectConfig[]

const host: SyncHost = {
  board: () => board,
  history: () => history,
  remap(moved) {
    for (const config of [board, ...history]) {
      for (const f of config.files) f.path = moved.get(f.path) ?? f.path
    }
  },
  historyChanged() {},
  boardChanged() {},
}

function sync(opts: { scan?: boolean } = { scan: true }): Promise<SyncReport> {
  return syncFolder(ROOT, host, opts, disk)
}

const snapshot = () => JSON.parse(JSON.stringify(board)) as ProjectConfig
const sound = (name: string) => board.files.find((f) => f.name === name)!
const tabsOf = (name: string) => sound(name).tabs.filter((t) => t !== 'All')
const tabNames = () => board.tabList.map((t) => t.name)
const groupNames = (tab: string) => board.separators.filter((s) => s.tab === tab).map((s) => s.name)
const groupOf = (name: string, tab: string) => {
  const id = captureBoardLayout(board, tab).groups.find((g) => g.paths.includes(sound(name).path))?.id
  return board.separators.find((s) => s.id === id)?.name ?? null
}

function addSound(path: string, tabs: string[] = []): SoundFile {
  const file: SoundFile = {
    name: base(path).replace(AUDIO, ''),
    path,
    id: `id${board.files.length}${Math.random().toString(36).slice(2, 8)}`,
    volume: 1,
    tabs: ['All', ...tabs],
    active: false,
    index: Number.MAX_SAFE_INTEGER,
    tabIndexes: {},
  }
  board.files.push(file)
  normalizeBoardIndexes(board)
  return file
}

function setTabs(name: string, tabs: string[]) {
  sound(name).tabs = ['All', ...tabs]
  normalizeBoardIndexes(board)
}

beforeEach(() => {
  disk = new FakeDisk()
  board = emptyConfig()
  history = []
  host.history = () => history
  endFolderSession()
})

describe('names of folders', () => {
  it('replaces what a file system does not take', () => {
    expect(folderName('A/B: C?', 'Tab')).toBe('A_B_ C_')
    expect(folderName('  dots... ', 'Tab')).toBe('dots')
    expect(folderName('', 'Group')).toBe('Group')
    expect(folderName('con', 'Tab')).toBe('con_')
    expect(folderName('.hidden', 'Tab')).toBe('_hidden')
    expect(folderName('x.snlink', 'Tab')).toBe('x.snlink_')
  })

  it('gives tabs that would share a folder a number', () => {
    board.tabList = [{ name: 'Memes' }, { name: 'memes' }, { name: 'A/B' }, { name: 'A_B' }]
    expect(tabFolders(board).map((t) => t.folder)).toEqual(['Memes', 'memes (2)', 'A_B', 'A_B (2)'])
  })
})

describe('opening a project folder', () => {
  it('takes tabs, groups and sounds from the folder', async () => {
    disk.file(`${SOUNDS}/loose.mp3`)
    disk.file(`${SOUNDS}/Memes/a.mp3`)
    disk.file(`${SOUNDS}/Memes/Cats/meow.wav`)
    disk.file(`${SOUNDS}/Memes/Cats/deep/purr.ogg`)
    disk.mkdirs(`${SOUNDS}/Empty`)

    const report = await sync()
    expect(report.changed).toBe(true)
    expect(tabNames()).toEqual(['Empty', 'Memes'])
    expect(groupNames('Memes')).toEqual(['Cats'])
    expect(tabsOf('loose')).toEqual([])
    expect(tabsOf('a')).toEqual(['Memes'])
    expect(groupOf('a', 'Memes')).toBeNull()
    expect(groupOf('meow', 'Memes')).toBe('Cats')
    expect(groupOf('purr', 'Memes')).toBe('Cats')
    // Nothing on disk was touched to get there.
    expect(disk.ops).toEqual([])
  })

  it('is quiet when board and folder agree', async () => {
    disk.file(`${SOUNDS}/Memes/a.mp3`)
    await sync()
    const before = snapshot()
    const report = await sync()
    expect(report.changed).toBe(false)
    expect(board).toEqual(before)
    expect(disk.ops).toEqual([])
    // And a save that only asks "anything to carry out?" does not even scan.
    disk.failScan = true
    expect((await sync({ scan: false })).errors).toEqual([])
  })

  it('concludes nothing when the sounds folder cannot be read', async () => {
    disk.file(`${SOUNDS}/Memes/a.mp3`)
    await sync()
    disk.failScan = true
    const report = await sync()
    expect(report.unreadable).toBe(true)
    expect(board.files).toHaveLength(1)
    disk.failScan = false
    expect((await sync()).changed).toBe(false)
    expect(board.files).toHaveLength(1)
  })
})

describe('changes made in the app', () => {
  beforeEach(async () => {
    disk.file(`${SOUNDS}/Memes/a.mp3`)
    disk.file(`${SOUNDS}/Memes/b.mp3`)
    disk.file(`${SOUNDS}/loose.mp3`)
    await sync()
    disk.ops = []
  })

  it('makes a folder for a new tab and a new group', async () => {
    board.tabList.push({ name: 'Drums' })
    board.separators.push({ id: 'g1', tab: 'Drums', position: 0, name: 'Kicks' })
    await sync({ scan: false })
    expect(disk.dirs.has(`${SOUNDS}/Drums/Kicks`)).toBe(true)
    expect(tabNames()).toEqual(['Memes', 'Drums'])
    expect(groupNames('Drums')).toEqual(['Kicks'])
  })

  it('moves the file when a sound goes to another tab', async () => {
    board.tabList.push({ name: 'Drums' })
    setTabs('a', ['Drums'])
    await sync({ scan: false })
    expect(disk.tree()).toEqual(['Drums/a.mp3', 'Memes/b.mp3', 'loose.mp3'])
    expect(sound('a').path).toBe(`${SOUNDS}/Drums/a.mp3`)
  })

  it('moves a loose sound into the tab it is put on', async () => {
    setTabs('loose', ['Memes'])
    await sync({ scan: false })
    expect(sound('loose').path).toBe(`${SOUNDS}/Memes/loose.mp3`)
    setTabs('loose', [])
    await sync({ scan: false })
    expect(sound('loose').path).toBe(`${SOUNDS}/loose.mp3`)
  })

  it('leaves a link in every further tab, and keeps the file where it is', async () => {
    board.tabList.push({ name: 'Drums' }, { name: 'Intro' })
    // The order of a sound's tabs says nothing about where its file is.
    setTabs('a', ['Intro', 'Drums', 'Memes'])
    await sync({ scan: false })
    expect(disk.tree()).toEqual([
      'Drums/a.mp3.snlink', 'Intro/a.mp3.snlink', 'Memes/a.mp3', 'Memes/b.mp3', 'loose.mp3',
    ])
    expect(tabsOf('a')).toEqual(['Intro', 'Drums', 'Memes'])

    // Off the tab that holds the file: it moves to the first one left.
    setTabs('a', ['Intro', 'Drums'])
    await sync({ scan: false })
    expect(disk.tree()).toEqual(['Drums/a.mp3.snlink', 'Intro/a.mp3', 'Memes/b.mp3', 'loose.mp3'])
    expect(disk.links.get(`${SOUNDS}/Drums/a.mp3.snlink`)?.target).toBe(`${SOUNDS}/Intro/a.mp3`)
    expect(tabsOf('a')).toEqual(['Intro', 'Drums'])
  })

  it('moves a sound into the folder of its group', async () => {
    board.separators.push({ id: 'g1', tab: 'Memes', position: 99, name: 'Cats' })
    const layout = captureBoardLayout(board, 'Memes')
    layout.orphans = layout.orphans.filter((p) => p !== sound('b').path)
    layout.groups.find((g) => g.id === 'g1')!.paths.push(sound('b').path)
    applyBoardLayout(board, 'Memes', layout)
    await sync({ scan: false })
    expect(disk.tree()).toEqual(['Memes/Cats/b.mp3', 'Memes/a.mp3', 'loose.mp3'])
    expect(groupOf('b', 'Memes')).toBe('Cats')

    // Renaming the group renames its folder.
    board.separators[0]!.name = 'Dogs'
    await sync({ scan: false })
    expect(disk.tree()).toEqual(['Memes/Dogs/b.mp3', 'Memes/a.mp3', 'loose.mp3'])
    expect(sound('b').path).toBe(`${SOUNDS}/Memes/Dogs/b.mp3`)
    expect(groupOf('b', 'Memes')).toBe('Dogs')
  })

  it('renames the folder with the tab and keeps every sound', async () => {
    history = [snapshot()]
    renameTabIn(board, 'Memes', 'Funny')
    await sync({ scan: false })
    expect(disk.tree()).toEqual(['Funny/a.mp3', 'Funny/b.mp3', 'loose.mp3'])
    expect(disk.ops.map((o) => o.op)).toEqual(['renameDir'])
    expect(sound('a').path).toBe(`${SOUNDS}/Funny/a.mp3`)
    expect(tabsOf('a')).toEqual(['Funny'])
    // The undo entry still calls the tab Memes, but knows where the files are.
    expect(history[0]!.files.map((f) => f.path).sort()).toEqual([
      `${SOUNDS}/Funny/a.mp3`, `${SOUNDS}/Funny/b.mp3`, `${SOUNDS}/loose.mp3`,
    ])

    // Undo: the folder gets its name back.
    board = JSON.parse(JSON.stringify(history[0]))
    await sync({ scan: false })
    expect(disk.tree()).toEqual(['Memes/a.mp3', 'Memes/b.mp3', 'loose.mp3'])
  })

  it('keeps the sounds on All when their tab is removed', async () => {
    removeTabFrom(board, 'Memes')
    await sync({ scan: false })
    expect(disk.tree()).toEqual(['a.mp3', 'b.mp3', 'loose.mp3'])
    expect(disk.dirs.has(`${SOUNDS}/Memes`)).toBe(false)
    expect(board.files).toHaveLength(3)
  })

  it('puts a deleted sound in the trash, and an undo brings it back', async () => {
    history = [snapshot()]
    const id = sound('a').id
    board.files = board.files.filter((f) => f.id !== id)
    await sync({ scan: false })
    expect(disk.tree()).toEqual(['Memes/b.mp3', 'loose.mp3'])
    expect(disk.trash.get(id)?.map((f) => f.name)).toEqual(['a.mp3'])
    expect(board.files).toHaveLength(2)

    board = JSON.parse(JSON.stringify(history[0]))
    await sync({ scan: false })
    expect(disk.tree()).toEqual(['Memes/a.mp3', 'Memes/b.mp3', 'loose.mp3'])
    expect(disk.trash.size).toBe(0)
    expect(board.files).toHaveLength(3)
  })

  it('copies an imported sound into the folder of its tab', async () => {
    disk.file('/music/horn.mp3')
    addSound('/music/horn.mp3', ['Memes'])
    await sync({ scan: false })
    expect(sound('horn').path).toBe(`${SOUNDS}/Memes/horn.mp3`)
    expect(disk.files.has('/music/horn.mp3')).toBe(true)
    expect(board.files).toHaveLength(4)
  })

  it('gives a copied sound another name when that one is taken', async () => {
    disk.file('/music/a.mp3', 7)
    addSound('/music/a.mp3', ['Memes']).name = 'other a'
    await sync({ scan: false })
    expect(sound('other a').path).toBe(`${SOUNDS}/Memes/a (2).mp3`)
    expect(disk.files.get(`${SOUNDS}/Memes/a.mp3`)).toBe(1)
  })

  it('links an imported sound when asked to, and never touches its file', async () => {
    disk.file('/music/horn.mp3')
    linkOnImport(ROOT, ['/music/horn.mp3'])
    addSound('/music/horn.mp3', ['Memes'])
    await sync({ scan: false })
    expect(sound('horn').path).toBe('/music/horn.mp3')
    expect(disk.tree()).toContain('Memes/horn.mp3.snlink')

    // Deleting it in the app removes the link. The file is not the project's.
    board.files = board.files.filter((f) => f.name !== 'horn')
    await sync({ scan: false })
    expect(disk.tree()).not.toContain('Memes/horn.mp3.snlink')
    expect(disk.files.has('/music/horn.mp3')).toBe(true)
    expect(disk.trash.size).toBe(0)
  })

  /** Gives a button another audio file, as the Record Editor and "Replace audio" do. Keeps the board before it for undo. */
  async function replace(name: string, path: string, size: number) {
    disk.file(path, size)
    history.push(snapshot())
    sound(name).path = path
    await sync({ scan: false })
  }
  /** Steps back and forth through the history, like the project store. */
  async function step(from: ProjectConfig[], to: ProjectConfig[]) {
    to.push(snapshot())
    board = from.pop()!
    await sync({ scan: false })
    await sync()
  }
  const sizeOf = (name: string) => disk.files.get(sound(name).path)

  it('takes a replaced sound back with an undo, and brings it again with a redo', async () => {
    const redo: ProjectConfig[] = []
    host.history = () => [...history, ...redo]
    await replace('a', '/tmp/a cut.wav', 50)
    expect(disk.tree()).toEqual(['Memes/a cut.wav', 'Memes/b.mp3', 'loose.mp3'])

    await step(history, redo)
    expect(disk.tree()).toEqual(['Memes/a.mp3', 'Memes/b.mp3', 'loose.mp3'])
    expect(sizeOf('a')).toBe(1)
    expect(board.files).toHaveLength(3)

    await step(redo, history)
    expect(disk.tree()).toEqual(['Memes/a cut.wav', 'Memes/b.mp3', 'loose.mp3'])
    expect(sizeOf('a')).toBe(50)
    expect(board.files).toHaveLength(3)
  })

  it('keeps every version of a sound that was replaced several times', async () => {
    const redo: ProjectConfig[] = []
    host.history = () => [...history, ...redo]
    await replace('a', '/tmp/a (2).wav', 50)
    await replace('a', '/tmp/a (3).wav', 60)
    for (const size of [50, 1]) {
      await step(history, redo)
      expect(sizeOf('a')).toBe(size)
      expect(board.files).toHaveLength(3)
    }
    for (const size of [50, 60]) {
      await step(redo, history)
      expect(sizeOf('a')).toBe(size)
      expect(board.files).toHaveLength(3)
    }
  })

  it('leads the links of a sound on several tabs to its new file, and back again with an undo', async () => {
    const redo: ProjectConfig[] = []
    host.history = () => [...history, ...redo]
    board.tabList.push({ name: 'Intro' })
    setTabs('a', ['Memes', 'Intro'])
    await sync({ scan: false })
    const link = () => [...disk.links].filter(([at]) => at.startsWith(`${SOUNDS}/Intro/`)).map(([, l]) => l.target)
    expect(link()).toEqual([`${SOUNDS}/Memes/a.mp3`])

    await replace('a', '/tmp/a cut.wav', 50)
    await sync()
    expect(link()).toEqual([`${SOUNDS}/Memes/a cut.wav`])
    expect(board.files).toHaveLength(3)

    await step(history, redo)
    expect(link()).toEqual([`${SOUNDS}/Memes/a.mp3`])
    expect(sizeOf('a')).toBe(1)
    expect(board.files).toHaveLength(3)
    expect(tabsOf('a')).toEqual(['Memes', 'Intro'])
  })

  it('replaces a linked sound without touching its file', async () => {
    const redo: ProjectConfig[] = []
    host.history = () => [...history, ...redo]
    disk.file('/music/horn.mp3', 7)
    linkOnImport(ROOT, ['/music/horn.mp3'])
    addSound('/music/horn.mp3', ['Memes'])
    await sync({ scan: false })

    await replace('horn', '/tmp/horn cut.wav', 50)
    await sync()
    expect(disk.files.get('/music/horn.mp3')).toBe(7)
    expect(disk.tree()).toContain('Memes/horn cut.wav')
    expect(disk.tree()).not.toContain('Memes/horn.mp3.snlink')
    expect(board.files).toHaveLength(4)

    await step(history, redo)
    expect(disk.files.get('/music/horn.mp3')).toBe(7)
    expect(sizeOf('horn')).toBe(7)
    expect(board.files).toHaveLength(4)
  })

  it('replaces a sound in a linked folder there, and an undo brings the old file back', async () => {
    const redo: ProjectConfig[] = []
    host.history = () => [...history, ...redo]
    disk.file('/drive/Drums/kick.wav', 7)
    disk.links.set(`${SOUNDS}/Drums.snlink`, { target: '/drive/Drums', folder: true })
    await sync()

    await replace('kick', '/tmp/kick cut.wav', 50)
    await sync()
    expect(sound('kick').path).toBe('/drive/Drums/kick cut.wav')
    expect(disk.files.has('/drive/Drums/kick.wav')).toBe(false)
    expect(board.files).toHaveLength(4)

    await step(history, redo)
    expect(sound('kick').path).toBe('/drive/Drums/kick.wav')
    expect(sizeOf('kick')).toBe(7)
    expect(disk.files.has('/drive/Drums/kick cut.wav')).toBe(false)
    expect(board.files).toHaveLength(4)
  })

  it('does not trash the file when the board names it by an old path', async () => {
    // A copy of the board from before a move, as an undo or a discard hands
    // back when it was not kept up to date.
    const stale = snapshot()
    board.tabList.push({ name: 'Drums' })
    setTabs('a', ['Drums'])
    await sync({ scan: false })
    host.remap(new Map())
    board = stale
    await sync({ scan: false })
    expect(disk.trash.size).toBe(0)
    expect(disk.tree()).toEqual(['Memes/a.mp3', 'Memes/b.mp3', 'loose.mp3'])
    expect(sound('a').path).toBe(`${SOUNDS}/Memes/a.mp3`)
  })
})

describe('changes made in the folder', () => {
  beforeEach(async () => {
    disk.file(`${SOUNDS}/Memes/a.mp3`, 11)
    disk.file(`${SOUNDS}/Memes/b.mp3`, 22)
    await sync()
    sound('a').color = 'red'
    sound('a').name = 'Air Horn'
    board.tabList[0]!.color = 'blue'
    history = [snapshot()]
    disk.ops = []
  })

  it('adds a sound for a new file, also to the undo entries', async () => {
    disk.file(`${SOUNDS}/Memes/c.mp3`)
    disk.file(`${SOUNDS}/New/d.mp3`)
    expect((await sync()).changed).toBe(true)
    expect(tabNames()).toEqual(['Memes', 'New'])
    expect(tabsOf('c')).toEqual(['Memes'])
    expect(tabsOf('d')).toEqual(['New'])
    // An undo must not take the new files for deleted ones.
    expect(history[0]!.files.map((f) => f.id).sort()).toEqual(board.files.map((f) => f.id).sort())
    expect(disk.ops).toEqual([])
  })

  it('removes the sound of a file that is gone', async () => {
    disk.rmFile(`${SOUNDS}/Memes/b.mp3`)
    await sync()
    expect(board.files.map((f) => f.name)).toEqual(['Air Horn'])
    expect(history[0]!.files).toHaveLength(1)
  })

  it('keeps colour and name of a sound that was moved to another tab', async () => {
    disk.mv(`${SOUNDS}/Memes/a.mp3`, `${SOUNDS}/Other/a.mp3`)
    await sync()
    expect(board.files).toHaveLength(2)
    expect(sound('Air Horn').color).toBe('red')
    expect(sound('Air Horn').path).toBe(`${SOUNDS}/Other/a.mp3`)
    expect(tabsOf('Air Horn')).toEqual(['Other'])
  })

  it('keeps a sound whose file was renamed, going by its size', async () => {
    sound('Air Horn').fileSize = 11
    sound('b').fileSize = 22
    disk.mv(`${SOUNDS}/Memes/a.mp3`, `${SOUNDS}/Memes/horn.mp3`)
    await sync()
    expect(board.files).toHaveLength(2)
    expect(sound('Air Horn').path).toBe(`${SOUNDS}/Memes/horn.mp3`)
    expect(sound('Air Horn').color).toBe('red')
  })

  it('renames the tab when its folder was renamed, and keeps its colour', async () => {
    disk.mv(`${SOUNDS}/Memes`, `${SOUNDS}/Funny`)
    await sync()
    expect(board.tabList).toEqual([{ name: 'Funny', color: 'blue' }])
    expect(tabsOf('Air Horn')).toEqual(['Funny'])
    expect(sound('Air Horn').path).toBe(`${SOUNDS}/Funny/a.mp3`)
    expect(board.files).toHaveLength(2)
    expect(disk.ops).toEqual([])
  })

  it('removes the tab of a folder that was deleted, with its sounds', async () => {
    disk.mv(`${SOUNDS}/Memes`, '/elsewhere/Memes')
    await sync()
    expect(tabNames()).toEqual([])
    expect(board.files).toEqual([])
  })

  it('puts a sound on a second tab when a link to it is dropped there', async () => {
    disk.mkdirs(`${SOUNDS}/Other`)
    disk.links.set(`${SOUNDS}/Other/a.mp3.snlink`, { target: `${SOUNDS}/Memes/a.mp3`, folder: false })
    await sync()
    expect(tabsOf('Air Horn')).toEqual(['Memes', 'Other'])
    expect(board.files).toHaveLength(2)
    expect(disk.ops).toEqual([])

    disk.links.delete(`${SOUNDS}/Other/a.mp3.snlink`)
    await sync()
    expect(tabsOf('Air Horn')).toEqual(['Memes'])
  })

  it('never calls a folder named All the tab All', async () => {
    disk.file(`${SOUNDS}/All/x.mp3`)
    await sync()
    expect(tabNames()).toEqual(['Memes', 'All (2)'])
    // The folder is renamed to match, so the next scan finds the same tab.
    expect(disk.dirs.has(`${SOUNDS}/All (2)`)).toBe(true)
    expect(sound('x').path).toBe(`${SOUNDS}/All (2)/x.mp3`)
    const before = snapshot()
    await sync()
    expect(board).toEqual(before)
  })
})

describe('linked folders', () => {
  beforeEach(async () => {
    disk.file('/drive/Drums/kick.wav')
    disk.file('/drive/Drums/Snares/s.wav')
    disk.links.set(`${SOUNDS}/Drums.snlink`, { target: '/drive/Drums', folder: true })
    disk.file(`${SOUNDS}/Memes/a.mp3`)
    await sync()
    disk.ops = []
  })

  it('is a tab whose sounds stay on the other disk', async () => {
    expect(tabNames().sort()).toEqual(['Drums', 'Memes'])
    expect(groupNames('Drums')).toEqual(['Snares'])
    expect(sound('kick').path).toBe('/drive/Drums/kick.wav')
    expect(groupOf('s', 'Drums')).toBe('Snares')
  })

  it('picks up a file added to the linked folder', async () => {
    disk.file('/drive/Drums/hat.wav')
    await sync()
    expect(tabsOf('hat')).toEqual(['Drums'])
  })

  it('keeps its sounds while the disk is away', async () => {
    disk.away.add('/drive/Drums')
    await sync()
    expect(tabNames().sort()).toEqual(['Drums', 'Memes'])
    expect(board.files.map((f) => f.name).sort()).toEqual(['a', 'kick', 's'])
    disk.away.clear()
    expect((await sync()).changed).toBe(false)
  })

  it('only unlinks when the tab is removed: the files stay, as sounds from outside', async () => {
    removeTabFrom(board, 'Drums')
    await sync({ scan: false })
    expect(disk.files.has('/drive/Drums/kick.wav')).toBe(true)
    expect(disk.files.has('/drive/Drums/Snares/s.wav')).toBe(true)
    expect(disk.links.has(`${SOUNDS}/Drums.snlink`)).toBe(false)
    expect(disk.trash.size).toBe(0)
    expect(disk.tree()).toEqual(['Memes/a.mp3', 'kick.wav.snlink', 's.wav.snlink'])
    expect(board.files).toHaveLength(3)
    expect(tabNames()).toEqual(['Memes'])
  })

  it('renames the link, not the folder it leads to', async () => {
    renameTabIn(board, 'Drums', 'Kit')
    await sync({ scan: false })
    expect(disk.links.has(`${SOUNDS}/Kit.snlink`)).toBe(true)
    expect(disk.files.has('/drive/Drums/kick.wav')).toBe(true)
    expect(sound('kick').path).toBe('/drive/Drums/kick.wav')
    expect(tabsOf('kick')).toEqual(['Kit'])
  })

  it('links a sound of the other disk into a tab of the project', async () => {
    setTabs('kick', ['Drums', 'Memes'])
    await sync({ scan: false })
    expect(disk.links.get(`${SOUNDS}/Memes/kick.wav.snlink`)?.target).toBe('/drive/Drums/kick.wav')
    expect(disk.files.has('/drive/Drums/kick.wav')).toBe(true)
  })
})

describe('a project folder that is still empty (Save As)', () => {
  it('copies every sound of the board into it', async () => {
    disk.file('/old/sounds/Memes/a.mp3')
    disk.file('/music/b.mp3')
    board.tabList.push({ name: 'Memes' })
    addSound('/old/sounds/Memes/a.mp3', ['Memes'])
    addSound('/music/b.mp3')
    beginFolderSession(ROOT, { fresh: true })
    const report = await sync({ scan: false })
    expect(disk.tree()).toEqual(['Memes/a.mp3', 'b.mp3'])
    expect(sound('a').path).toBe(`${SOUNDS}/Memes/a.mp3`)
    expect(report.moved.get('/music/b.mp3')).toBe(`${SOUNDS}/b.mp3`)
    expect(disk.files.has('/old/sounds/Memes/a.mp3')).toBe(true)
    expect(board.files).toHaveLength(2)
  })
})

describe('a link that cannot be written', () => {
  it('does not cost the sound: it is copied in instead', async () => {
    await sync()
    board.tabList = [{ name: 'Memes' }]
    disk.file('/music/a.mp3')
    addSound('/music/a.mp3', ['Memes'])
    linkOnImport(ROOT, ['/music/a.mp3'])
    disk.failLinks = true
    const report = await sync()
    await sync()
    expect(report.errors).toContain('no links here')
    expect(board.files.map((f) => f.path)).toEqual([`${SOUNDS}/Memes/a.mp3`])
    expect(tabsOf('a')).toEqual(['Memes'])
    expect(disk.files.has('/music/a.mp3')).toBe(true)
  })
})
