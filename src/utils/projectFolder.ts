/**
 * Turning a project into a project folder: the file, its sounds in `sounds`
 * and its images in `gifs`, all in one folder of its own.
 *
 * Nothing here touches the project store. `openProject` and `saveAs` call it
 * from inside their project operation.
 */
import { invoke } from '@tauri-apps/api/core'
import { normalizeBoardIndexes } from '~/utils/boardLayout'
import {
  inspectProject, loadProject, readProject,
  type ProjectConfig,
} from '~/utils/db'
import { folderName } from '~/utils/folderLayout'
import { beginFolderSession, linkOnImport, syncFolder, type SyncReport } from '~/utils/folderSync'
import { dirOf, joinOsPath, pathSegments } from '~/utils/pathPortability'
import { locateMovedSounds } from '~/utils/soundLocate'
import { resolveImportedPaths } from '~/utils/soundboardZip'
import { tt } from '~/utils/tt'

/** Answer of the Tauri command `folder_estimate`; mirrors the Rust `FolderEstimate`. */
export interface FolderEstimate {
  files: number
  missing: number
  bytes: number
  freeBytes: number | null
  writable: boolean
  taken: boolean
}

/** Looks at the sounds at `paths` and at the folder they are to go to. Changes nothing. */
export function estimateFolder(target: string, paths: string[] = []): Promise<FolderEstimate> {
  return invoke<FolderEstimate>('folder_estimate', { target, paths })
}

/** What a project brings into a folder of its own. */
export interface FolderNeeds {
  /** Paths of the sounds that are on disk or were expected there. */
  paths: string[]
  /** Sounds that are only inside the project file. */
  embedded: number
  /** Room needed besides the files at `paths`: embedded sounds and the project file. */
  extraBytes: number
}

/** Reads the project at `src` and tells what a folder for it has to hold. Changes nothing. */
export async function folderNeeds(src: string): Promise<FolderNeeds> {
  const { config } = await loadProject(src)
  resolveImportedPaths(config, dirOf(src))
  const moved = await locateMovedSounds(config, src)
  const sounds = config.files.map((f) => ({ id: f.id, path: moved.get(f.path) ?? f.path }))
  const inside = new Map<string, number>()
  try {
    const rows = await readProject(src, (d) => d.select<{ sound_id: string; byte_len: number }[]>(
      'SELECT sound_id, byte_len FROM media',
    ))
    for (const row of rows ?? []) inside.set(row.sound_id, Number(row.byte_len) || 0)
  } catch { /* A project without stored audio has no such table. */ }
  let extraBytes = (await inspectProject(src)).sizeBytes || 0
  if (!inside.size) return { paths: sounds.map((s) => s.path), embedded: 0, extraBytes }
  const there = await invoke<boolean[]>('paths_exist_abs', { paths: sounds.map((s) => s.path) })
  const paths: string[] = []
  let embedded = 0
  sounds.forEach((s, i) => {
    const size = there[i] ? undefined : inside.get(s.id)
    if (size === undefined) {
      paths.push(s.path)
      return
    }
    embedded++
    extraBytes += size
  })
  return { paths, embedded, extraBytes }
}

/** `<dir>/<name>`, or with ` 2`, ` 3`… behind it: the first that is not there yet. */
export async function freeFolder(dir: string, name: string): Promise<string> {
  for (let n = 1; n < 500; n++) {
    const folder = joinOsPath(dir, n > 1 ? `${name} ${n}` : name)
    if (!(await invoke<boolean>('path_exists_abs', { path: folder }))) return folder
  }
  return joinOsPath(dir, `${name} ${Date.now()}`)
}

/**
 * Where the folder of the project at `src` goes unless the user says
 * otherwise: next to it, under its name. A project that has a folder of its
 * own already (`Board/project.sninja`) gets one beside that.
 */
export async function suggestFolder(src: string): Promise<{ dir: string; name: string }> {
  const file = pathSegments(src).pop() ?? ''
  const inOwn = /^project\.(sninja|db)$/i.test(file)
  const dir = inOwn ? dirOf(dirOf(src)) : dirOf(src)
  const raw = inOwn ? pathSegments(dirOf(src)).pop() ?? '' : file.replace(/\.(sninja|db)$/i, '')
  const free = await freeFolder(dir, folderName(raw, 'Project'))
  return { dir, name: pathSegments(free).pop()! }
}

/** Fails unless `root` is a folder a new project may have: not there yet, or empty. */
export async function claimProjectFolder(root: string): Promise<void> {
  if ((await estimateFolder(root))?.taken) throw new Error(tt('projectFolder.taken'))
}

/** Takes a folder away that `claimProjectFolder` allowed and a failed attempt filled. */
export async function releaseProjectFolder(root: string): Promise<void> {
  try {
    await invoke('delete_dir_abs', { path: root })
  } catch (e) {
    console.error('Failed to remove the unfinished project folder', e)
  }
}

/** Throws when a folder just filled lacks sounds of the board, named by `ids`. */
export function checkFilled(report: SyncReport, ids: string[], board: ProjectConfig): void {
  if (report.unreadable) throw new Error(report.errors[0] ?? tt('projectFolder.incomplete'))
  const there = new Set(board.files.map((f) => f.id))
  if (ids.some((id) => !there.has(id))) {
    throw new Error([tt('projectFolder.incomplete'), report.errors[0]].filter(Boolean).join('\n\n'))
  }
}

/**
 * What to tell about a folder just filled with the sounds at `paths`, or
 * null. A sound that was missing before shows as such on its button and is
 * no news.
 */
export async function fillProblem(report: SyncReport, root: string, paths: string[]): Promise<string | null> {
  if (!report.errors.length) return null
  const missing = (await estimateFolder(root, paths))?.missing ?? 0
  return report.errors.length > missing ? report.errors[0]! : null
}

/** What `fillProjectFolder` works on. */
export interface FillRequest {
  root: string
  /** The board. Its paths point into the folder afterwards. */
  board: ProjectConfig
  /** Every other copy of the board that is kept. */
  kept: ProjectConfig[]
  /** Sounds get links instead of copies. */
  link: boolean
  /** Sounds unpacked from the project file. Always copied: there is no other file of them. */
  unpacked: Set<string>
  /** Folder of the folder project this one is made from, whose images come along. */
  gifsFrom: string | null
  remap(moved: Map<string, string>): void
  historyChanged(entry: ProjectConfig): void
}

/**
 * Makes the folders of a project folder and brings the sounds and images of
 * a board there. The originals are only read.
 *
 * Resolves with what one of the files could not be brought in for, or null.
 * Such a sound stays on the board with the path it had. Throws when the
 * folder cannot be used, a sound would be lost, or the user cancelled.
 */
export async function fillProjectFolder(req: FillRequest): Promise<string | null> {
  const { root, board, kept } = req
  await invoke('folder_init', { root })
  if (req.gifsFrom) {
    await invoke('folder_copy_gifs', { fromRoot: req.gifsFrom, toRoot: root })
  } else {
    const ids = new Set<string>()
    for (const config of [board, ...kept]) {
      for (const f of config.files ?? []) if (f.gifId) ids.add(f.gifId)
    }
    await invoke('folder_adopt_gifs', { root, ids: [...ids] })
  }
  beginFolderSession(root, { fresh: true })
  if (req.link) linkOnImport(root, board.files.map((f) => f.path).filter((p) => !req.unpacked.has(p)))
  const ids = board.files.map((f) => f.id)
  const paths = board.files.map((f) => f.path)
  const report = await syncFolder(root, {
    board: () => board,
    history: () => kept,
    remap: req.remap,
    historyChanged: req.historyChanged,
    boardChanged: () => normalizeBoardIndexes(board),
  })
  checkFilled(report, ids, board)
  return fillProblem(report, root, paths)
}
