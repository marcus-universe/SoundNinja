/**
 * Folder projects: how the board and the folder next to the project file are
 * kept the same. Nothing here touches a file; this is the reasoning, and
 * `folderSync.ts` carries it out.
 *
 * On disk a tab is a folder below `sounds`, a group is a folder inside it,
 * and a sound is an audio file. A sound that is on several tabs has its file
 * in one of them and a link (`name.snlink`) in the others. A file directly
 * in `sounds` is on `All` only. A link may also point out of the project: to
 * one file, or to a folder that then is a tab or a group.
 *
 * Both sides can change, so there are three states:
 *
 * - the **board** on screen,
 * - the **folder** as the last scan found it,
 * - the **baseline**: what both agreed on after the last sync.
 *
 * What differs between board and baseline was done in the app and is carried
 * out on disk (`planRenames`, `planFiles`, `planFinish`). What differs
 * between folder and baseline was done outside and is taken over into the
 * board (`planIngest`, `applyDelta`). Sounds are told apart by the id of
 * their button, never by position, so an undo that brings back an old board
 * still names the right files.
 */
import type { ProjectConfig, Separator, SoundFile } from '~/utils/db'
import {
  applyBoardLayout, captureBoardLayout, changingGroups, groupMembership, newSeparatorId, normalizeBoardIndexes,
  removeTabFrom, renameTabIn, setSoundSpotOnTab,
} from '~/utils/boardLayout'
import { audioDisplayName, pathKey } from '~/utils/importReview'
import { newSoundId } from '~/utils/soundId'

// ── What the backend reports and takes ────────────────────────────────────────

/** A tab or group folder found by `folder_scan`. Mirrors the Rust `ScanDir`. */
export interface ScanDir {
  /** `Memes` or `Memes/Cats`: the name it has in the project. */
  rel: string
  /** The folder the files are really in (elsewhere, for a link). */
  abs: string
  linked: boolean
  /** A link whose target is not there. */
  missing: boolean
}

/** A sound or a link to one. Mirrors the Rust `ScanFile`. */
export interface ScanFile {
  /** `rel` of the folder it counts for; empty for the sounds folder itself. */
  dir: string
  /** The audio file: the file itself, or what the link points to. */
  path: string
  link: boolean
  missing: boolean
  size: number
  mtimeMs: number
}

/** Answer of the Tauri command `folder_scan`. */
export interface FolderScan {
  soundsDir: string
  dirs: ScanDir[]
  files: ScanFile[]
}

/** One change to the folder. Mirrors the Rust `Op`. */
export type FolderOp =
  | { op: 'makeDir'; dir: string }
  | { op: 'renameDir'; from: string; to: string }
  | { op: 'removeDir'; dir: string }
  | { op: 'moveFile'; from: string; dir: string }
  | { op: 'copyFile'; from: string; dir: string }
  | { op: 'restore'; id: string; name: string; from: string; dir: string }
  | { op: 'trash'; path: string; id: string }
  | { op: 'writeLink'; dir: string; target: string; folder?: boolean; name?: string }
  | { op: 'removeLink'; dir: string; target: string }

/** Answer to one `FolderOp`. `path` is where the file or folder is now. */
export interface FolderOpResult {
  ok: boolean
  path: string | null
  error: string | null
}

// ── Layout ────────────────────────────────────────────────────────────────────

/** One place a sound shows up: a tab (null: the sounds folder itself) and a group on it (by separator id). */
export interface Entry {
  tab: string | null
  group: string | null
}

/**
 * A sound as the folder holds it. `managed`: its file is inside the project
 * (or inside a linked folder) and lives at `home`. Otherwise the file is
 * somewhere else and the project only has links to it.
 */
export interface LayoutSound {
  id: string
  path: string
  managed: boolean
  home: Entry | null
  links: Entry[]
}

/** A tab and the name of its folder, which differs when the tab's name is not a valid file name. */
export interface LayoutTab {
  name: string
  folder: string
}

/** A group (by separator id) and the name of its folder inside the tab's folder. */
export interface LayoutGroup {
  id: string
  tab: string
  folder: string
}

/** What is where: the folder as the board implies it, or as a scan found it. */
export interface Layout {
  tabs: LayoutTab[]
  groups: LayoutGroup[]
  sounds: Map<string, LayoutSound>
}

/** The part of a scan the planning needs: where the folders really are. */
export interface FolderCtx {
  soundsDir: string
  dirs: ScanDir[]
}

/** A layout with nothing in it: the baseline of a project folder that is still to be filled. */
export function emptyLayout(): Layout {
  return { tabs: [], groups: [], sounds: new Map() }
}

const fold = (s: string) => s.toLowerCase()
const ROOT: Entry = { tab: null, group: null }

function entryKey(e: Entry): string {
  return `${e.tab ?? ''}\n${e.group ?? ''}`
}

function baseName(path: string): string {
  return String(path || '').replace(/^.*[\\/]/, '')
}

/** Whether `path` is below the folder `root`. */
export function isInside(path: string, root: string): boolean {
  const r = pathKey(root).replace(/\/+$/, '')
  return !!r && pathKey(path).startsWith(`${r}/`)
}

// ── Names ─────────────────────────────────────────────────────────────────────

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const MAX_NAME = 120

/**
 * A folder name for a tab or group that every file system takes: no
 * `<>:"/\|?*`, no dot or space at the end, none of the names Windows keeps
 * for devices. A leading dot would hide the folder from the scan, and the
 * ending of a link file would make it read as one.
 */
export function folderName(name: string, fallback: string): string {
  let out = String(name ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .trim()
    .slice(0, MAX_NAME)
    .replace(/[. ]+$/, '')
  if (out.startsWith('.')) out = `_${out.slice(1)}`
  if (!out) out = fallback
  if (RESERVED.test(out) || /\.snlink$/i.test(out)) out = `${out}_`
  return out
}

/** `want`, or `want (2)`, `want (3)`… : the first that `taken` (lower case) does not hold. Adds it. */
function claim(want: string, taken: Set<string>): string {
  let name = want
  for (let n = 2; taken.has(fold(name)); n++) name = `${want} (${n})`
  taken.add(fold(name))
  return name
}

/**
 * The folder of every tab, in the order of the tab bar. Two tabs whose names
 * give the same folder (`A/B` and `A_B`, or `memes` and `Memes`, which are
 * one folder on Windows and on a Mac) get a number; the earlier tab keeps
 * the plain name.
 */
export function tabFolders(config: ProjectConfig): LayoutTab[] {
  const taken = new Set<string>()
  const out: LayoutTab[] = []
  const seen = new Set<string>()
  for (const t of config.tabList ?? []) {
    if (!t?.name || t.name === 'All' || seen.has(t.name)) continue
    seen.add(t.name)
    out.push({ name: t.name, folder: claim(folderName(t.name, 'Tab'), taken) })
  }
  return out
}

/** The folder of every group of `tab`, in board order, named like the group. */
export function groupFolders(config: ProjectConfig, tab: string): LayoutGroup[] {
  const taken = new Set<string>()
  return (config.separators ?? [])
    .filter((s) => s.tab === tab)
    .slice()
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((s) => ({ id: s.id, tab, folder: claim(folderName(s.name ?? '', 'Group'), taken) }))
}

/** A tab name for a folder found on disk: its name, unless that is `All` or taken. */
function freeTabName(want: string, taken: Set<string>): string {
  return claim(want, taken)
}

// ── From the board ────────────────────────────────────────────────────────────

/**
 * The folder path (below `sounds`, `/` between the parts) of an entry, or
 * null when the layout has no such tab.
 */
export function entryRel(layout: Layout, entry: Entry): string | null {
  if (entry.tab == null) return ''
  const tab = layout.tabs.find((t) => t.name === entry.tab)
  if (!tab) return null
  const group = entry.group
    ? layout.groups.find((g) => g.id === entry.group && g.tab === entry.tab)
    : undefined
  return group ? `${tab.folder}/${group.folder}` : tab.folder
}

/**
 * Tabs that were renamed between two layouts, old name → new name. A rename
 * leaves no trace on the board, so it is read from the shape of the change:
 * one name gone and one new, or a new name at the position of a gone one.
 */
export function detectTabRenames(prev: LayoutTab[], next: LayoutTab[]): Map<string, string> {
  const before = new Set(prev.map((t) => t.name))
  const after = new Set(next.map((t) => t.name))
  const gone = prev.filter((t) => !after.has(t.name))
  const fresh = next.filter((t) => !before.has(t.name))
  const out = new Map<string, string>()
  if (gone.length === 1 && fresh.length === 1) {
    out.set(gone[0]!.name, fresh[0]!.name)
    return out
  }
  const used = new Set<string>()
  for (const t of gone) {
    const at = next[prev.indexOf(t)]
    if (at && !before.has(at.name) && !used.has(at.name)) {
      used.add(at.name)
      out.set(t.name, at.name)
    }
  }
  return out
}

/**
 * The folder as the board wants it.
 *
 * `prev` is the baseline. It decides which of a sound's tabs holds the file:
 * the one that held it before, as long as the sound is still on that tab,
 * and otherwise its first tab. Without that, reordering a sound's tabs would
 * move its file around. It also tells which linked folders the board has let
 * go of: their sounds are no longer the project's to move.
 *
 * `adopt` says whether a sound new to the board, with a file outside the
 * project, is to be copied in (true) or linked (false).
 */
export function computeLayout(
  config: ProjectConfig,
  ctx: FolderCtx,
  prev?: Layout,
  adopt: (sound: SoundFile) => boolean = () => false,
): Layout {
  const tabs = tabFolders(config)
  const tabNames = new Set(tabs.map((t) => t.name))
  const groups: LayoutGroup[] = []
  const membership = new Map<string, Map<string, string>>()
  for (const t of tabs) {
    groups.push(...groupFolders(config, t.name))
    membership.set(t.name, groupMembership(config, t.name))
  }
  const renamed = prev ? detectTabRenames(prev.tabs, tabs) : new Map<string, string>()
  const nowCalled = (tab: string) => renamed.get(tab) ?? tab

  // Folder name on disk → tab, as far as the baseline knows the folder.
  const tabOfFolder = new Map<string, string>()
  for (const t of prev?.tabs ?? tabs) tabOfFolder.set(fold(t.folder), prev ? nowCalled(t.name) : t.name)

  // A linked folder whose tab or group is gone from the board is about to be
  // unlinked. Its files stay where they are and are sounds from outside then.
  const roots: string[] = [ctx.soundsDir]
  for (const d of ctx.dirs) {
    if (!d.linked) continue
    const [tabFolder, groupFolder] = d.rel.split('/')
    const tab = tabOfFolder.get(fold(tabFolder ?? ''))
    let alive = true
    if (prev && tab !== undefined) {
      if (!tabNames.has(tab)) alive = false
      else if (groupFolder) {
        const was = prev.groups.find((g) => nowCalled(g.tab) === tab && fold(g.folder) === fold(groupFolder))
        if (was && !groups.some((g) => g.id === was.id && g.tab === tab)) alive = false
      }
    }
    if (alive) roots.push(d.abs)
  }

  const located = (path: string): string | undefined => {
    for (const d of ctx.dirs) {
      if (d.rel.includes('/') || !isInside(path, d.abs)) continue
      return tabOfFolder.get(fold(d.rel))
    }
    return undefined
  }

  const sounds = new Map<string, LayoutSound>()
  for (const f of config.files ?? []) {
    if (!f?.id || !f.path || sounds.has(f.id)) continue
    const onTabs = [...new Set((f.tabs ?? []).filter((t) => t !== 'All' && tabNames.has(t)))]
    const entry = (tab: string): Entry => ({ tab, group: membership.get(tab)?.get(f.path) ?? null })
    const before = prev?.sounds.get(f.id)
    const samePath = !!before && pathKey(before.path) === pathKey(f.path)
    const inside = roots.some((root) => isInside(f.path, root))
    const managed = inside || (!samePath && adopt(f))
    if (!managed) {
      sounds.set(f.id, {
        id: f.id,
        path: f.path,
        managed: false,
        home: null,
        links: onTabs.length ? onTabs.map(entry) : [{ ...ROOT }],
      })
      continue
    }
    let homeTab: string | null = null
    const stayed = samePath && before?.home?.tab != null ? nowCalled(before.home.tab) : undefined
    if (stayed !== undefined && onTabs.includes(stayed)) {
      homeTab = stayed
    } else {
      const at = inside ? located(f.path) : undefined
      homeTab = at !== undefined && onTabs.includes(at) ? at : (onTabs[0] ?? null)
    }
    sounds.set(f.id, {
      id: f.id,
      path: f.path,
      managed: true,
      home: homeTab == null ? { ...ROOT } : entry(homeTab),
      links: onTabs.filter((t) => t !== homeTab).map(entry),
    })
  }
  return { tabs, groups, sounds }
}

// ── Board → folder ────────────────────────────────────────────────────────────

/** A folder rename, both names as paths below `sounds`. */
export interface RenameStep {
  from: string
  to: string
}

/**
 * Renames in an order that never needs a name still in use. Two folders that
 * swap names go through a spare name.
 */
function orderRenames(wanted: RenameStep[]): RenameStep[] {
  const pending = wanted.filter((r) => r.from !== r.to)
  const out: RenameStep[] = []
  let spare = 0
  while (pending.length) {
    const sources = new Set(pending.map((r) => fold(r.from)))
    const at = pending.findIndex((r) => fold(r.from) === fold(r.to) || !sources.has(fold(r.to)))
    if (at >= 0) {
      out.push(pending.splice(at, 1)[0]!)
      continue
    }
    const stuck = pending[0]!
    const parked = `${stuck.from} ~${++spare}`
    out.push({ from: stuck.from, to: parked })
    stuck.from = parked
  }
  return out
}

/**
 * First step of carrying a board change to the folder: the renames of tab
 * and group folders, and the baseline with those renames already in it
 * (`renamed`), which is what the later steps compare against.
 */
export function planRenames(prev: Layout, next: Layout): { steps: RenameStep[]; renamed: Layout } {
  const tabRenames = detectTabRenames(prev.tabs, next.tabs)
  const nowCalled = (tab: string) => tabRenames.get(tab) ?? tab
  const nextTab = new Map(next.tabs.map((t) => [t.name, t]))

  const tabSteps: RenameStep[] = []
  const tabs = prev.tabs.map((t) => {
    const target = nextTab.get(nowCalled(t.name))
    if (!target) return { ...t }
    if (target.folder !== t.folder) tabSteps.push({ from: t.folder, to: target.folder })
    return { name: target.name, folder: target.folder }
  })
  const folderOf = new Map(tabs.map((t) => [t.name, t.folder]))

  const groupSteps: RenameStep[] = []
  const groups = prev.groups.map((g) => {
    const tab = nowCalled(g.tab)
    const target = next.groups.find((n) => n.id === g.id && n.tab === tab)
    const tabFolder = folderOf.get(tab)
    if (!target || tabFolder == null) return { ...g, tab }
    if (target.folder !== g.folder) {
      groupSteps.push({ from: `${tabFolder}/${g.folder}`, to: `${tabFolder}/${target.folder}` })
    }
    return { id: g.id, tab, folder: target.folder }
  })

  const move = (e: Entry): Entry => ({ tab: e.tab == null ? null : nowCalled(e.tab), group: e.group })
  const sounds = new Map<string, LayoutSound>()
  for (const [id, s] of prev.sounds) {
    sounds.set(id, { ...s, home: s.home ? move(s.home) : null, links: s.links.map(move) })
  }
  return {
    steps: [...orderRenames(tabSteps), ...orderRenames(groupSteps)],
    renamed: { tabs, groups, sounds },
  }
}

/** What a file operation of `planFiles` is for. */
export type FileOpKind = 'dir' | 'move' | 'copy' | 'restore'

/** The second step: folders to make and files to move, copy or bring back. `owners[i]` is the sound `ops[i]` is for. */
export interface FilePlan {
  ops: FolderOp[]
  owners: ({ id: string; kind: FileOpKind } | null)[]
  /** Files a button no longer points to (its sound was swapped): to the trash, once the new file is in place. */
  replaced: { id: string; path: string }[]
}

/**
 * Second step: folders for new tabs and groups, and for every sound whose
 * file is not where the board wants it, the move. `prev` is the baseline
 * after `planRenames`.
 */
export function planFiles(prev: Layout, next: Layout, ctx: FolderCtx): FilePlan {
  const plan: FilePlan = { ops: [], owners: [], replaced: [] }
  const push = (op: FolderOp, owner: FilePlan['owners'][number]) => {
    plan.ops.push(op)
    plan.owners.push(owner)
  }
  for (const t of next.tabs) {
    if (!prev.tabs.some((p) => p.name === t.name)) push({ op: 'makeDir', dir: t.folder }, null)
  }
  for (const g of next.groups) {
    if (prev.groups.some((p) => p.id === g.id && p.tab === g.tab)) continue
    const rel = entryRel(next, { tab: g.tab, group: g.id })
    if (rel) push({ op: 'makeDir', dir: rel }, null)
  }
  const roots = [ctx.soundsDir, ...ctx.dirs.filter((d) => d.linked).map((d) => d.abs)]
  for (const s of next.sounds.values()) {
    const before = prev.sounds.get(s.id)
    const samePath = !!before && pathKey(before.path) === pathKey(s.path)
    const dir = s.managed && s.home ? entryRel(next, s.home) : null
    const inProject = roots.some((root) => isInside(s.path, root))
    // The button got a file from outside: the one it had is not needed any more.
    if (before && !samePath && before.managed && !inProject) plan.replaced.push({ id: s.id, path: before.path })
    if (!s.managed || dir == null) continue
    if (!before || !samePath) {
      if (!inProject) {
        push({ op: 'copyFile', from: s.path, dir }, { id: s.id, kind: 'copy' })
        continue
      }
      // Back by an undo: in the trash, or still lying where the board says.
      // The trash may hold several files of a button that got another sound
      // more than once: the board says which one by its name. When it is not
      // there, the path is one from an older copy of the board, and the file
      // is where the baseline has it.
      const from = before?.managed ? before.path : s.path
      push({ op: 'restore', id: s.id, name: baseName(s.path), from, dir }, { id: s.id, kind: 'restore' })
      continue
    }
    if (!before.managed) continue
    const was = before.home ? entryRel(prev, before.home) : null
    if (was == null || fold(was) !== fold(dir)) {
      push({ op: 'moveFile', from: s.path, dir }, { id: s.id, kind: 'move' })
    }
  }
  return plan
}

/**
 * The layout once the file operations ran: every sound at its new path, and
 * one whose operation failed left where it was, so that nothing later is
 * planned around a move that did not happen.
 *
 * `moved` is what the board has to rewrite (path it has now → path on disk).
 * `replaced` are the old files of buttons that got another sound, also by an
 * undo, less those whose new file did not arrive: then the old one is all
 * there is.
 */
export function settleFiles(
  prev: Layout,
  next: Layout,
  plan: FilePlan,
  results: FolderOpResult[],
): { applied: Layout; moved: Map<string, string>; errors: string[]; replaced: FilePlan['replaced'] } {
  const applied: Layout = { tabs: next.tabs, groups: next.groups, sounds: new Map(next.sounds) }
  const moved = new Map<string, string>()
  const errors: string[] = []
  const failed = new Set<string>()
  const replaced = [...plan.replaced]
  plan.owners.forEach((owner, i) => {
    const result = results[i]
    if (result && !result.ok && result.error) errors.push(result.error)
    if (!owner) return
    const sound = next.sounds.get(owner.id)
    if (!sound) return
    if (result?.ok && result.path) {
      if (result.path !== sound.path) moved.set(sound.path, result.path)
      applied.sounds.set(owner.id, { ...sound, path: result.path })
      // An undo brought back the file the button had before. The one it takes
      // the place of goes to the trash in turn, for a redo.
      const before = prev.sounds.get(owner.id)
      if (owner.kind === 'restore' && before?.managed) replaced.push({ id: owner.id, path: before.path })
      return
    }
    failed.add(owner.id)
    const before = prev.sounds.get(owner.id)
    if (owner.kind === 'copy') {
      // Could not be copied in: it stays a sound from outside, with links.
      const links = [sound.home, ...sound.links].filter((e): e is Entry => !!e)
      applied.sounds.set(owner.id, { ...sound, managed: false, home: null, links })
    } else if (owner.kind === 'move') {
      if (before) applied.sounds.set(owner.id, { ...before })
    } else if (before && pathKey(before.path) !== pathKey(sound.path)) {
      // The board named a file that is not there (a path from an old copy of
      // the board). The file the baseline knows is the sound: back to it.
      applied.sounds.set(owner.id, { ...before })
      moved.set(sound.path, before.path)
    }
  })
  // A file that only moved is gone from its old place, where another sound
  // may be by now: what a button points to is never one to throw away.
  const inUse = new Set([...applied.sounds.values()].map((s) => pathKey(s.path)))
  return { applied, moved, errors, replaced: replaced.filter((r) => !failed.has(r.id) && !inUse.has(pathKey(r.path))) }
}

/**
 * Last step: links, the trash, and folders nobody needs any more. `prev` is
 * the baseline after `planRenames`, `applied` the layout from `settleFiles`.
 */
export function planFinish(prev: Layout, applied: Layout, replaced: FilePlan['replaced'] = []): FolderOp[] {
  const ops: FolderOp[] = []
  const linksOf = (layout: Layout, s: LayoutSound) => {
    const out = new Map<string, { dir: string; target: string }>()
    for (const e of s.links) {
      const dir = entryRel(layout, e)
      if (dir != null) out.set(`${fold(dir)}\n${pathKey(s.path)}`, { dir, target: s.path })
    }
    return out
  }
  for (const s of applied.sounds.values()) {
    const before = prev.sounds.get(s.id)
    const had = before ? linksOf(prev, before) : new Map<string, { dir: string; target: string }>()
    const wants = linksOf(applied, s)
    for (const [key, link] of had) {
      if (!wants.has(key)) ops.push({ op: 'removeLink', dir: link.dir, target: link.target })
    }
    for (const [key, link] of wants) {
      if (!had.has(key)) ops.push({ op: 'writeLink', dir: link.dir, target: link.target })
    }
  }
  for (const s of prev.sounds.values()) {
    if (applied.sounds.has(s.id)) continue
    for (const link of linksOf(prev, s).values()) {
      ops.push({ op: 'removeLink', dir: link.dir, target: link.target })
    }
    if (s.managed) ops.push({ op: 'trash', path: s.path, id: s.id })
  }
  for (const r of replaced) ops.push({ op: 'trash', path: r.path, id: r.id })
  const goneTabs = new Set(prev.tabs.filter((t) => !applied.tabs.some((n) => n.name === t.name)).map((t) => t.name))
  for (const g of prev.groups) {
    // A group goes with its tab. Asking for it by itself would reach into the
    // folder a linked tab points to, which is only being unlinked.
    if (goneTabs.has(g.tab)) continue
    if (applied.groups.some((n) => n.id === g.id && n.tab === g.tab)) continue
    const rel = entryRel(prev, { tab: g.tab, group: g.id })
    if (rel) ops.push({ op: 'removeDir', dir: rel })
  }
  for (const t of prev.tabs) {
    if (!applied.tabs.some((n) => n.name === t.name)) ops.push({ op: 'removeDir', dir: t.folder })
  }
  return ops
}

// ── Folder → board ────────────────────────────────────────────────────────────

/**
 * What changed in the folder, as changes to a board. Applied to the board on
 * screen and to every undo/redo entry alike (`applyDelta`): what happened
 * outside the app is not something an undo takes back.
 */
export interface Delta {
  renameTabs: { from: string; to: string }[]
  addTabs: string[]
  removeTabs: string[]
  renameGroups: { id: string; name: string }[]
  addGroups: { id: string; tab: string; name: string }[]
  removeGroups: string[]
  /** Sounds that moved, or are on other tabs or in another group now. */
  changes: { id: string; path: string; entries: Entry[] }[]
  adds: { id: string; path: string; size: number; entries: Entry[] }[]
  removes: string[]
}

function emptyDelta(): Delta {
  return {
    renameTabs: [], addTabs: [], removeTabs: [], renameGroups: [], addGroups: [], removeGroups: [],
    changes: [], adds: [], removes: [],
  }
}

/** True when the delta changes nothing. */
export function isEmptyDelta(d: Delta): boolean {
  return Object.values(d).every((list) => (list as unknown[]).length === 0)
}

/**
 * Pairs folders that are gone with folders that are new, by the files in
 * them: a folder that was renamed outside the app still holds the same
 * files. Without files to go by, one gone and one new are taken as a rename.
 */
function pairRenamed<G, N>(
  gone: G[],
  fresh: N[],
  filesOfGone: (g: G) => Set<string>,
  filesOfNew: (n: N) => Set<string>,
): Map<G, N> {
  const out = new Map<G, N>()
  const taken = new Set<N>()
  for (const g of gone) {
    const mine = filesOfGone(g)
    if (!mine.size) continue
    let best: N | undefined
    let bestScore = 0
    for (const n of fresh) {
      if (taken.has(n)) continue
      const theirs = filesOfNew(n)
      let score = 0
      for (const name of mine) if (theirs.has(name)) score++
      if (score > bestScore) {
        best = n
        bestScore = score
      }
    }
    if (best !== undefined && bestScore * 2 >= mine.size) {
      taken.add(best)
      out.set(g, best)
    }
  }
  const left = gone.filter((g) => !out.has(g))
  const open = fresh.filter((n) => !taken.has(n))
  if (left.length === 1 && open.length === 1 && !filesOfGone(left[0]!).size && !filesOfNew(open[0]!).size) {
    out.set(left[0]!, open[0]!)
  }
  return out
}

/**
 * Compares a scan with the baseline: what was added, removed, moved or
 * renamed outside the app. Returns those changes and the layout the scan
 * shows, which is the next baseline.
 *
 * A sound whose file is gone is removed from the board, unless it lies
 * behind a link whose target is not there: a disk that is unplugged does not
 * mean its sounds were deleted.
 */
export function planIngest(base: Layout, config: ProjectConfig, scan: FolderScan): { delta: Delta; layout: Layout } {
  const delta = emptyDelta()
  const tabDirs = scan.dirs.filter((d) => !d.rel.includes('/'))
  const groupDirs = scan.dirs.filter((d) => d.rel.includes('/'))
  const realFiles = scan.files.filter((f) => !f.link)
  const linkFiles = scan.files.filter((f) => f.link)
  const namesIn = (dir: string, deep: boolean) => new Set(
    realFiles
      .filter((f) => fold(f.dir) === fold(dir) || (deep && fold(f.dir).startsWith(`${fold(dir)}/`)))
      .map((f) => fold(baseName(f.path))),
  )
  const namesOf = (pick: (s: LayoutSound) => boolean) => new Set(
    [...base.sounds.values()].filter((s) => s.managed && pick(s)).map((s) => fold(baseName(s.path))),
  )

  // ── Tabs ──
  const baseTabByFolder = new Map(base.tabs.map((t) => [fold(t.folder), t]))
  const scanTabFolders = new Set(tabDirs.map((d) => fold(d.rel)))
  const goneTabs = base.tabs.filter((t) => !scanTabFolders.has(fold(t.folder)))
  const newTabDirs = tabDirs.filter((d) => !baseTabByFolder.has(fold(d.rel)))
  const tabPairs = pairRenamed(
    goneTabs,
    newTabDirs,
    (t) => namesOf((s) => s.home?.tab === t.name),
    (d) => namesIn(d.rel, true),
  )
  const takenTabs = new Set<string>(['all'])
  for (const t of config.tabList ?? []) {
    if (t?.name && !goneTabs.some((g) => g.name === t.name)) takenTabs.add(fold(t.name))
  }
  const tabOfDir = new Map<string, string>()
  const tabRenamed = new Map<string, string>()
  for (const d of tabDirs) {
    const known = baseTabByFolder.get(fold(d.rel))
    if (known) tabOfDir.set(fold(d.rel), known.name)
  }
  for (const [tab, dir] of tabPairs) {
    const name = freeTabName(dir.rel, takenTabs)
    delta.renameTabs.push({ from: tab.name, to: name })
    tabRenamed.set(tab.name, name)
    tabOfDir.set(fold(dir.rel), name)
  }
  for (const t of goneTabs) {
    if (!tabPairs.has(t)) delta.removeTabs.push(t.name)
  }
  for (const d of newTabDirs) {
    if (tabOfDir.has(fold(d.rel))) continue
    const name = freeTabName(d.rel, takenTabs)
    delta.addTabs.push(name)
    tabOfDir.set(fold(d.rel), name)
  }
  const tabs: LayoutTab[] = tabDirs.map((d) => ({ name: tabOfDir.get(fold(d.rel))!, folder: d.rel }))

  // ── Groups ──
  const groups: LayoutGroup[] = []
  const groupOfDir = new Map<string, string>()
  for (const tabDir of tabDirs) {
    const tab = tabOfDir.get(fold(tabDir.rel))!
    const inTab = groupDirs.filter((d) => fold(d.rel).startsWith(`${fold(tabDir.rel)}/`))
    const folderOf = (d: ScanDir) => d.rel.slice(tabDir.rel.length + 1)
    const baseGroups = base.groups.filter((g) => (tabRenamed.get(g.tab) ?? g.tab) === tab)
    if (tabDir.missing) {
      // A linked tab whose disk is away: its groups cannot be seen, which
      // does not mean they are gone.
      for (const g of baseGroups) {
        groups.push({ ...g, tab })
        groupOfDir.set(fold(`${tabDir.rel}/${g.folder}`), g.id)
      }
      continue
    }
    const byFolder = new Map(baseGroups.map((g) => [fold(g.folder), g]))
    const scanFolders = new Set(inTab.map((d) => fold(folderOf(d))))
    const gone = baseGroups.filter((g) => !scanFolders.has(fold(g.folder)))
    const fresh = inTab.filter((d) => !byFolder.has(fold(folderOf(d))))
    const pairs = pairRenamed(
      gone,
      fresh,
      (g) => namesOf((s) => s.home?.group === g.id),
      (d) => namesIn(d.rel, false),
    )
    for (const d of inTab) {
      const known = byFolder.get(fold(folderOf(d)))
      if (known) groupOfDir.set(fold(d.rel), known.id)
    }
    for (const [group, dir] of pairs) {
      delta.renameGroups.push({ id: group.id, name: folderOf(dir) })
      groupOfDir.set(fold(dir.rel), group.id)
    }
    for (const g of gone) {
      if (!pairs.has(g)) delta.removeGroups.push(g.id)
    }
    for (const d of fresh) {
      if (groupOfDir.has(fold(d.rel))) continue
      const id = newSeparatorId()
      delta.addGroups.push({ id, tab, name: folderOf(d) })
      groupOfDir.set(fold(d.rel), id)
    }
    for (const d of inTab) groups.push({ id: groupOfDir.get(fold(d.rel))!, tab, folder: folderOf(d) })
  }

  const entryOfDir = (dir: string): Entry => {
    if (!dir) return { ...ROOT }
    const [tabFolder] = dir.split('/')
    return { tab: tabOfDir.get(fold(tabFolder!)) ?? null, group: groupOfDir.get(fold(dir)) ?? null }
  }

  // ── Files ──
  const realByKey = new Map(realFiles.map((f) => [pathKey(f.path), f]))
  const baseByKey = new Map([...base.sounds.values()].map((s) => [pathKey(s.path), s]))
  const away = scan.dirs.filter((d) => d.missing).map((d) => d.abs)
  const unreachable = (path: string) => away.some((root) => isInside(path, root))
  const sizeOf = new Map((config.files ?? []).map((f) => [f.id, f.fileSize]))

  const home = new Map<string, { path: string; entry: Entry }>()
  const lost: LayoutSound[] = []
  for (const s of base.sounds.values()) {
    const found = realByKey.get(pathKey(s.path))
    if (found) home.set(s.id, { path: found.path, entry: entryOfDir(found.dir) })
    else if (s.managed && !unreachable(s.path)) lost.push(s)
  }
  const unclaimed = new Set(realFiles.filter((f) => !baseByKey.has(pathKey(f.path))))
  const claimFile = (s: LayoutSound, f: ScanFile) => {
    unclaimed.delete(f)
    home.set(s.id, { path: f.path, entry: entryOfDir(f.dir) })
  }
  // A file that is gone and one of the same name that is new: it was moved.
  for (const s of lost) {
    const name = fold(baseName(s.path))
    const same = [...unclaimed].filter((f) => fold(baseName(f.path)) === name)
    if (!same.length) continue
    let pick: ScanFile | undefined = same.length === 1 ? same[0] : undefined
    if (!pick) {
      const size = sizeOf.get(s.id)
      const bySize = same.filter((f) => f.size === size)
      const wasTab = s.home?.tab != null ? (tabRenamed.get(s.home.tab) ?? s.home.tab) : null
      const byTab = same.filter((f) => entryOfDir(f.dir).tab === wasTab)
      pick = bySize.length === 1 ? bySize[0] : byTab.length === 1 ? byTab[0] : undefined
    }
    if (pick) claimFile(s, pick)
  }
  // Renamed: the only file gone and the only new one of that very size.
  const stillLost = lost.filter((s) => !home.has(s.id))
  for (const s of stillLost) {
    const size = sizeOf.get(s.id)
    if (size == null) continue
    if (stillLost.filter((o) => sizeOf.get(o.id) === size).length !== 1) continue
    const same = [...unclaimed].filter((f) => f.size === size)
    if (same.length === 1) claimFile(s, same[0]!)
  }

  const usedIds = new Set<string>((config.files ?? []).map((f) => f.id).filter(Boolean))
  const added = new Map<string, { id: string; path: string; size: number; managed: boolean; entries: Entry[] }>()
  const addSound = (path: string, size: number, managed: boolean) => {
    const key = pathKey(path)
    let sound = added.get(key)
    if (!sound) {
      const id = newSoundId(usedIds)
      usedIds.add(id)
      sound = { id, path, size, managed, entries: [] }
      added.set(key, sound)
    }
    return sound
  }
  for (const f of unclaimed) addSound(f.path, f.size, true).entries.push(entryOfDir(f.dir))

  // ── Links ──
  const idByKey = new Map<string, string>()
  for (const s of base.sounds.values()) idByKey.set(pathKey(s.path), s.id)
  for (const [id, at] of home) idByKey.set(pathKey(at.path), id)
  const linksOf = new Map<string, Entry[]>()
  for (const l of linkFiles) {
    const key = pathKey(l.path)
    const entry = entryOfDir(l.dir)
    const fresh = added.get(key)
    if (fresh) {
      fresh.entries.push(entry)
      continue
    }
    const id = idByKey.get(key)
    if (id) {
      linksOf.set(id, [...(linksOf.get(id) ?? []), entry])
      continue
    }
    // A link to a file the board does not have yet: a sound from outside.
    if (!l.missing) addSound(l.path, l.size, false).entries.push(entry)
  }

  // ── What each sound of the baseline is now ──
  const sounds = new Map<string, LayoutSound>()
  const tidy = (homeEntry: Entry | null, links: Entry[]): Entry[] => {
    const seen = new Set<string>()
    if (homeEntry?.tab != null) seen.add(homeEntry.tab)
    const out: Entry[] = []
    for (const e of links) {
      // Twice on one tab is once, and a link next to the file itself says nothing.
      const tab = e.tab ?? ''
      if (homeEntry && e.tab == null) continue
      if (seen.has(tab)) continue
      seen.add(tab)
      out.push(e)
    }
    return out
  }
  const sameEntries = (a: LayoutSound, b: LayoutSound) => {
    if ((a.home ? entryKey(a.home) : '-') !== (b.home ? entryKey(b.home) : '-')) return false
    const keys = (s: LayoutSound) => s.links.map(entryKey).sort().join('|')
    return keys(a) === keys(b)
  }
  const baseEntry = (e: Entry): Entry => ({ tab: e.tab == null ? null : (tabRenamed.get(e.tab) ?? e.tab), group: e.group })
  for (const s of base.sounds.values()) {
    const at = home.get(s.id)
    const links = linksOf.get(s.id) ?? []
    let now: LayoutSound
    if (at) {
      now = { id: s.id, path: at.path, managed: true, home: at.entry, links: tidy(at.entry, links) }
    } else if (s.managed) {
      if (!unreachable(s.path)) {
        delta.removes.push(s.id)
        continue
      }
      // Behind a link that leads nowhere right now: kept as it was.
      now = { ...s, home: s.home ? baseEntry(s.home) : null, links: s.links.map(baseEntry) }
    } else {
      if (!links.length) {
        delta.removes.push(s.id)
        continue
      }
      now = { id: s.id, path: s.path, managed: false, home: null, links: tidy(null, links) }
    }
    sounds.set(s.id, now)
    const was: LayoutSound = { ...s, home: s.home ? baseEntry(s.home) : null, links: s.links.map(baseEntry) }
    if (pathKey(now.path) !== pathKey(s.path) || !sameEntries(was, now)) {
      delta.changes.push({
        id: s.id,
        path: now.path,
        entries: [now.home, ...now.links].filter((e): e is Entry => !!e),
      })
    }
  }
  for (const a of added.values()) {
    const [first, ...rest] = a.entries
    const homeEntry = a.managed ? (first ?? { ...ROOT }) : null
    const links = tidy(homeEntry, a.managed ? rest : a.entries)
    sounds.set(a.id, { id: a.id, path: a.path, managed: a.managed, home: homeEntry, links })
    delta.adds.push({
      id: a.id,
      path: a.path,
      size: a.size,
      entries: [homeEntry, ...links].filter((e): e is Entry => !!e),
    })
  }
  return { delta, layout: { tabs, groups, sounds } }
}

/** Puts the sound at `path` into `group` of `tab` (null: above the groups), at the end. */
function placeInGroup(config: ProjectConfig, tab: string, path: string, group: string | null): void {
  const layout = captureBoardLayout(config, tab)
  const without = (list: string[]) => list.filter((p) => p !== path)
  layout.orphans = without(layout.orphans)
  for (const g of layout.groups) g.paths = without(g.paths)
  const target = group ? layout.groups.find((g) => g.id === group) : undefined
  if (target) target.paths.push(path)
  else layout.orphans.push(path)
  applyBoardLayout(config, tab, layout)
}

/** Makes `sound` be on exactly the tabs and groups of `entries`. True when that changed something. */
function setEntries(config: ProjectConfig, sound: SoundFile, entries: Entry[]): boolean {
  const known = new Set((config.tabList ?? []).map((t) => t.name))
  const wanted = entries.filter((e) => e.tab != null && known.has(e.tab)) as { tab: string; group: string | null }[]
  const tabs = wanted.map((e) => e.tab)
  const current = (sound.tabs ?? []).filter((t) => t !== 'All')
  let changed = false
  if (current.length !== tabs.length || current.some((t) => !tabs.includes(t))) {
    // Tabs it was on keep their place in the list; new ones come after.
    sound.tabs = ['All', ...current.filter((t) => tabs.includes(t)), ...tabs.filter((t) => !current.includes(t))]
    for (const key of Object.keys(sound.tabIndexes ?? {})) {
      if (!sound.tabs.includes(key)) delete sound.tabIndexes[key]
    }
    for (const key of Object.keys(sound.tabSpots ?? {})) {
      if (!sound.tabs.includes(key)) setSoundSpotOnTab(sound, key, undefined)
    }
    changed = true
  }
  for (const e of wanted) {
    const group = e.group && (config.separators ?? []).some((s) => s.id === e.group && s.tab === e.tab)
      ? e.group
      : null
    const placed = sound.tabIndexes?.[e.tab] != null
    if (placed && (groupMembership(config, e.tab).get(sound.path) ?? null) === group) continue
    placeInGroup(config, e.tab, sound.path, group)
    changed = true
  }
  return changed
}

/**
 * Applies folder changes to a board: the one on screen, or an undo/redo
 * entry. True when the board is different afterwards. An entry that does not
 * have a sound, tab or group the delta names simply skips that part.
 */
export function applyDelta(config: ProjectConfig, delta: Delta, now = Date.now()): boolean {
  if (isEmptyDelta(delta)) return false
  let changed = false
  if (!config.tabList) config.tabList = []
  if (!config.separators) config.separators = []
  if (!config.files) config.files = []

  for (const r of delta.renameTabs) {
    if (renameTabIn(config, r.from, r.to)) changed = true
  }
  for (const name of delta.addTabs) {
    if (name === 'All' || config.tabList.some((t) => t.name === name)) continue
    config.tabList.push({ name })
    changed = true
  }
  for (const g of delta.addGroups) {
    if (config.separators.some((s) => s.id === g.id)) continue
    if (!config.tabList.some((t) => t.name === g.tab)) continue
    const last = Math.max(
      -1,
      ...config.separators.filter((s) => s.tab === g.tab).map((s) => s.position ?? 0),
      ...config.files.filter((f) => f.tabs?.includes(g.tab)).map((f) => f.tabIndexes?.[g.tab] ?? 0),
    )
    const sep: Separator = { id: g.id, tab: g.tab, position: last + 1, name: g.name }
    config.separators.push(sep)
    changed = true
  }
  for (const r of delta.renameGroups) {
    const sep = config.separators.find((s) => s.id === r.id)
    if (sep && sep.name !== r.name) {
      sep.name = r.name
      changed = true
    }
  }

  const byId = new Map(config.files.map((f) => [f.id, f]))
  const paths = new Set(config.files.map((f) => f.path))
  for (const c of delta.changes) {
    const sound = byId.get(c.id)
    if (!sound) continue
    if (sound.path !== c.path && !paths.has(c.path)) {
      // The order on a tab is kept by path: take it along.
      paths.delete(sound.path)
      paths.add(c.path)
      sound.path = c.path
      changed = true
    }
    if (setEntries(config, sound, c.entries)) changed = true
  }
  for (const a of delta.adds) {
    if (byId.has(a.id) || paths.has(a.path)) continue
    const sound: SoundFile = {
      name: audioDisplayName(baseName(a.path)),
      path: a.path,
      id: a.id,
      volume: 1,
      tabs: ['All'],
      active: false,
      // No slot yet: `normalizeBoardIndexes` puts it at the end of `All`.
      index: Number.MAX_SAFE_INTEGER,
      tabIndexes: {},
      tagIds: [],
      addedAt: now,
      fileSize: a.size,
    }
    config.files.push(sound)
    byId.set(a.id, sound)
    paths.add(a.path)
    setEntries(config, sound, a.entries)
    changed = true
  }
  if (delta.removes.length) {
    const gone = new Set(delta.removes)
    const kept = config.files.filter((f) => !gone.has(f.id))
    if (kept.length !== config.files.length) {
      config.files = kept
      changed = true
    }
  }
  for (const id of delta.removeGroups) {
    const sep = config.separators.find((s) => s.id === id)
    if (!sep) continue
    // Its sounds go above the groups; by position alone they would fall
    // into the group before it.
    const layout = captureBoardLayout(config, sep.tab)
    const members = layout.groups.find((g) => g.id === id)?.paths ?? []
    layout.orphans.push(...members)
    layout.groups = layout.groups.filter((g) => g.id !== id)
    changingGroups(config, sep.tab, () => {
      config.separators = config.separators.filter((s) => s.id !== id)
      applyBoardLayout(config, sep.tab, layout)
    })
    changed = true
  }
  for (const name of delta.removeTabs) {
    if (!config.tabList.some((t) => t.name === name)) continue
    removeTabFrom(config, name)
    changed = true
  }
  if (changed) normalizeBoardIndexes(config)
  return changed
}
