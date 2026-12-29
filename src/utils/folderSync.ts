/**
 * Folder projects: carries out what `folderLayout.ts` works out.
 *
 * One pass (`syncFolder`) does, in this order:
 *
 * 1. what the board changed since the last pass goes to the folder (folders
 *    renamed and made, files moved, links written, deleted sounds to the
 *    project's trash),
 * 2. the folder is scanned,
 * 3. what changed there without the app goes to the board and to every
 *    undo/redo entry.
 *
 * Always the board first: a change made in the app would otherwise look like
 * its opposite made outside (a sound removed from the board is a file the
 * scan still finds).
 *
 * Nothing here queues. The project store calls `syncFolder` from inside its
 * project operations, so a pass never runs next to a save or an open.
 */
import {
  applyDelta, computeLayout, emptyLayout, isEmptyDelta, isInside, planFiles, planFinish, planIngest,
  planRenames, settleFiles,
  type FolderOp, type FolderOpResult, type FolderScan, type Layout,
} from '~/utils/folderLayout'
import type { ProjectConfig, SoundFile } from '~/utils/db'
import { AUDIO_EXTENSIONS, pathKey } from '~/utils/importReview'

/** What a pass needs from whoever owns the board. */
export interface SyncHost {
  /** The board on screen. Changed in place. */
  board(): ProjectConfig
  /** Every other copy of the board that is kept: undo and redo entries, the state of the last save. */
  history(): ProjectConfig[]
  /** Files were moved (old path → new path): rewrite the paths on the board and in the history. */
  remap(moved: Map<string, string>): void
  /** A history entry was changed and has to be stored again. */
  historyChanged(entry: ProjectConfig): void
  /** The board was changed by what was found in the folder. */
  boardChanged(): void
}

/** What a pass did. */
export interface SyncReport {
  /** The folder changed the board. */
  changed: boolean
  /** Files the pass moved, old path → new path. */
  moved: Map<string, string>
  /** Operations that failed, as the backend put it. */
  errors: string[]
  /** The sounds folder could not be read: nothing was compared. */
  unreadable: boolean
}

interface Session {
  root: string
  /** What board and folder agreed on after the last pass. Null before the first. */
  base: Layout | null
  scan: FolderScan | null
  /** Sounds being imported that are to be linked, not copied in (by `pathKey`). */
  linked: Set<string>
}

let session: Session | null = null

/** The backend, or what stands in for it in a test. */
export interface FolderBackend {
  scan(root: string): Promise<FolderScan>
  apply(root: string, ops: FolderOp[]): Promise<FolderOpResult[]>
}

const tauriBackend: FolderBackend = {
  async scan(root) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<FolderScan>('folder_scan', { root, exts: [...AUDIO_EXTENSIONS] })
  },
  async apply(root, ops) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<FolderOpResult[]>('folder_apply', { root, ops })
  },
}

/**
 * Starts over for the project folder `root`. `fresh`: nothing of the board
 * is in that folder yet (Save As into a new folder), so every sound is
 * copied there. Otherwise the board as it is counts as what the folder held
 * at the last save, and the first pass takes over what changed since.
 */
export function beginFolderSession(root: string, opts: { fresh?: boolean } = {}): void {
  session = { root, base: opts.fresh ? emptyLayout() : null, scan: null, linked: new Set() }
}

/** Forgets the folder. The next pass starts over. */
export function endFolderSession(): void {
  session = null
}

/** The session for `root`, started when it is not the one running. */
function sessionFor(root: string): Session {
  if (!session || session.root !== root) beginFolderSession(root)
  return session!
}

/**
 * Sounds about to be added to the board that are to get a link in the
 * project folder. A sound not named here is copied in.
 */
export function linkOnImport(root: string, paths: string[]): void {
  const s = sessionFor(root)
  for (const path of paths) s.linked.add(pathKey(path))
}

/** The folders outside the project the last scan found linked, for the watcher. */
export function linkedFolders(): string[] {
  return (session?.scan?.dirs ?? []).filter((d) => d.linked && !d.missing).map((d) => d.abs)
}

/** `path` with the folder `from` at its start replaced by `to`. */
function rebase(path: string, from: string, to: string): string {
  const cut = from.replace(/[\\/]+$/, '').length
  return to.replace(/[\\/]+$/, '') + path.slice(cut)
}

/** Board → folder. True when anything was done on disk. */
async function push(s: Session, host: SyncHost, report: SyncReport, backend: FolderBackend): Promise<boolean> {
  if (!s.scan || !s.base) return false
  const adopt = (f: SoundFile) => !s.linked.has(pathKey(f.path))
  const note = (results: FolderOpResult[]) => {
    for (const r of results) if (!r.ok && r.error) report.errors.push(r.error)
  }
  const remap = (moved: Map<string, string>) => {
    if (!moved.size) return
    host.remap(moved)
    for (const [from, to] of moved) report.moved.set(from, to)
  }
  let ran = false
  let next = computeLayout(host.board(), s.scan, s.base, adopt)
  const { steps, renamed } = planRenames(s.base, next)
  let prev = renamed

  if (steps.length) {
    ran = true
    const absOf = new Map(s.scan.dirs.map((d) => [d.rel.toLowerCase(), d.abs]))
    const results = await backend.apply(s.root, steps.map((r) => ({ op: 'renameDir' as const, ...r })))
    note(results)
    // A renamed folder takes its files along: every path below it changes.
    const moved = new Map<string, string>()
    const known = new Set<string>()
    for (const config of [host.board(), ...host.history()]) {
      for (const f of config.files ?? []) known.add(f.path)
    }
    for (const sound of prev.sounds.values()) known.add(sound.path)
    steps.forEach((step, i) => {
      const result = results[i]
      const from = absOf.get(step.from.toLowerCase())
      if (!result?.ok || !result.path) return
      absOf.set(step.to.toLowerCase(), result.path)
      if (!from || pathKey(from) === pathKey(result.path)) return
      for (const path of known) {
        const at = moved.get(path) ?? path
        if (isInside(at, from)) moved.set(path, rebase(at, from, result.path))
      }
    })
    // One that failed leaves the folder as the old baseline has it. The scan
    // that follows shows what is there, and the board follows the folder.
    if (results.some((r) => !r.ok)) return true
    remap(moved)
    for (const [id, sound] of prev.sounds) {
      const to = moved.get(sound.path)
      if (to) prev.sounds.set(id, { ...sound, path: to })
    }
    s.base = prev
    s.scan = await backend.scan(s.root)
    next = computeLayout(host.board(), s.scan, prev, adopt)
    prev = planRenames(prev, next).renamed
  }

  const plan = planFiles(prev, next, s.scan)
  const results = plan.ops.length ? await backend.apply(s.root, plan.ops) : []
  if (plan.ops.length) ran = true
  const settled = settleFiles(prev, next, plan, results)
  report.errors.push(...settled.errors)
  remap(settled.moved)

  const finish = planFinish(prev, settled.applied, settled.replaced)
  if (finish.length) {
    ran = true
    note(await backend.apply(s.root, finish))
  }
  s.base = settled.applied
  s.linked.clear()
  return ran
}

/** Folder → board. True when the board is different afterwards. */
function pull(s: Session, host: SyncHost): boolean {
  if (!s.scan || !s.base) return false
  const { delta, layout } = planIngest(s.base, host.board(), s.scan)
  let changed = false
  if (!isEmptyDelta(delta)) {
    changed = applyDelta(host.board(), delta)
    for (const entry of host.history()) {
      if (applyDelta(entry, delta)) host.historyChanged(entry)
    }
    if (changed) host.boardChanged()
  }
  s.base = layout
  return changed
}

/** A change made here is settled within this many rounds of push, scan and pull. */
const MAX_PASSES = 3

/**
 * Brings board and folder together (see the top of this file).
 *
 * `scan`: look at the folder even when the board has nothing to carry out
 * (the folder reported a change, the window got the focus, the project was
 * just opened). Without it a pass that finds the board unchanged costs no
 * disk access at all, so a save can always ask for one first.
 */
export async function syncFolder(
  root: string,
  host: SyncHost,
  opts: { scan?: boolean } = {},
  backend: FolderBackend = tauriBackend,
): Promise<SyncReport> {
  const report: SyncReport = { changed: false, moved: new Map(), errors: [], unreadable: false }
  const s = sessionFor(root)
  let look = !!opts.scan
  let fresh = false
  try {
    if (!s.scan) {
      s.scan = await backend.scan(s.root)
      fresh = true
      look = true
    }
    if (!s.base) s.base = computeLayout(host.board(), s.scan)
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const ran = await push(s, host, report, backend)
      if (session !== s) return report
      if (ran || (look && !fresh)) s.scan = await backend.scan(s.root)
      if (!ran && !look) break
      if (pull(s, host)) report.changed = true
      look = false
      fresh = false
    }
  } catch (e) {
    // The sounds folder is away (a stick pulled, a share offline). Nothing
    // is known about it then, and nothing must be concluded: the next pass
    // scans again and compares with the same baseline.
    report.unreadable = true
    report.errors.push(e instanceof Error ? e.message : String(e))
    if (session === s) s.scan = null
  }
  return report
}
