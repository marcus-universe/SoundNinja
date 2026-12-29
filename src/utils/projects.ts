import { invoke } from '@tauri-apps/api/core'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { tt } from '~/utils/tt'
import { inspectProject } from '~/utils/db'

/**
 * A project found in the projects folder. Mirrors the Rust `ProjectInfo`:
 * `name` is the name of its folder, `dbPath` the absolute path of the project
 * file inside.
 */
export interface ProjectInfo {
  name: string
  dbPath: string
}

/** Preferred project file extension for new saves / creates. */
export const PROJECT_EXT = 'sninja'
/** Legacy extension still accepted when opening. */
export const PROJECT_EXT_LEGACY = 'db'

/**
 * File types the native dialogs offer. Built when a dialog opens, so the name
 * follows the language chosen at that moment. The shape matches
 * `@tauri-apps/plugin-dialog` `DialogFilter` (extensions must be mutable).
 */
function projectFilter(extensions: string[]): { name: string; extensions: string[] } {
  return { name: tt('native.filterProject'), extensions }
}

const PROJECT_BASENAME_SNINJA = `project.${PROJECT_EXT}`
const PROJECT_BASENAME_DB = `project.${PROJECT_EXT_LEGACY}`

function sep(base: string): string {
  return base.includes('\\') ? '\\' : '/'
}

function join(base: string, ...parts: string[]): string {
  const s = sep(base)
  return [base.replace(/[\\/]+$/, ''), ...parts].join(s)
}

/** Sanitises a user-entered project name into a safe folder name. */
export function safeProjectName(name: string): string {
  return name.replace(/[^a-z0-9_\- ]/gi, '_').replace(/\s+/g, '_')
}

/** Absolute path of a project's file: <projectsPath>/<name>/project.sninja */
export function projectDbPath(projectsPath: string, name: string): string {
  return join(projectsPath, safeProjectName(name), PROJECT_BASENAME_SNINJA)
}

/**
 * Calls the Tauri command `list_projects`: every subfolder of `projectsPath`
 * that holds a `project.sninja` or, failing that, a legacy `project.db`,
 * sorted by name without regard to case. A folder that is not there gives an
 * empty list. Project files saved anywhere else are not found this way.
 */
export async function listProjects(projectsPath: string): Promise<ProjectInfo[]> {
  return invoke<ProjectInfo[]>('list_projects', { projectsPath })
}

/** Creates a project folder (the DB itself is created on first open). */
export async function createProjectFolder(projectsPath: string, name: string): Promise<string> {
  const folder = join(projectsPath, safeProjectName(name))
  await invoke('make_dir_abs', { path: folder })
  return join(folder, PROJECT_BASENAME_SNINJA)
}

function asPathString(item: unknown): string | null {
  if (typeof item === 'string' && item) return item
  if (item && typeof item === 'object' && 'path' in item) {
    const path = (item as { path?: unknown }).path
    if (typeof path === 'string' && path) return path
  }
  return null
}

/** Tauri open dialog may return a string, a one-item array, `{ path }`, or null. */
export function pickOpenPath(selected: unknown): string | null {
  return pickOpenPaths(selected)[0] ?? null
}

/** Same as pickOpenPath but keeps every selected path (multi-file dialogs). */
export function pickOpenPaths(selected: unknown): string[] {
  if (selected == null) return []
  const items = Array.isArray(selected) ? selected : [selected]
  const out: string[] = []
  for (const item of items) {
    const path = asPathString(item)
    if (path) out.push(path)
  }
  return out
}

/** Native "Open Project" dialog. Lives here so Vue SFCs avoid TSX-generic parse bugs. */
export async function pickProjectFile(): Promise<string | null> {
  const selected = await openDialog({
    title: tt('native.openProject'),
    filters: [projectFilter([PROJECT_EXT, PROJECT_EXT_LEGACY])],
    multiple: false,
  })
  return pickOpenPath(selected)
}

/**
 * Native folder dialog for a new project. The folder picked (or made in the
 * dialog) becomes the project folder. Null when the dialog was cancelled.
 */
export async function pickProjectFolder(defaultPath?: string, title?: string): Promise<string | null> {
  const selected = await openDialog({
    title: title ?? tt('native.newProjectFolder'),
    directory: true,
    multiple: false,
    ...(defaultPath ? { defaultPath } : {}),
  })
  return pickOpenPath(selected)
}

/** The project files a folder may hold: the current name first, then the legacy one. */
export function projectFilesIn(folder: string): string[] {
  return [join(folder, PROJECT_BASENAME_SNINJA), join(folder, PROJECT_BASENAME_DB)]
}

/**
 * Native "Save Project As" dialog. What is typed there is the name of the
 * project folder; returns the project file in it, or null.
 */
export async function pickSaveProjectFolder(defaultPath: string): Promise<string | null> {
  const path = await saveDialog({ title: tt('native.saveProjectAs'), defaultPath })
  if (!path) return null
  // Some systems put an empty file where the user pointed at.
  await removeInvalidProjectPlaceholder(path)
  return join(savedFolderPath(path), PROJECT_BASENAME_SNINJA)
}

/** The folder a name typed in the save dialog stands for: `Board.sninja` is `Board`. */
export function savedFolderPath(path: string): string {
  return path.replace(/[\\/]+$/, '').replace(/([^\\/])\.(sninja|db)$/i, '$1')
}

/** Parent directory of a file path. */
export function parentDir(filePath: string): string {
  return filePath.replace(/[\\/][^\\/]+$/, '')
}

/** Ensures the parent folder of a project file path exists. */
export async function ensureProjectParentDir(absPath: string): Promise<void> {
  const parent = parentDir(absPath)
  if (!parent || parent === absPath) return
  await invoke('make_dir_abs', { path: parent })
}

/**
 * Save dialogs on Windows often create a 0-byte placeholder. Remove it so the
 * project is created from scratch. Only ever deletes an empty file — the size
 * comes from a stat, the file itself is not read.
 */
export async function removeInvalidProjectPlaceholder(absPath: string): Promise<void> {
  try {
    const info = await inspectProject(absPath)
    // `status` matters: a file that could not be looked at reports size 0 too.
    if (info.status === 'new' && info.exists && info.sizeBytes === 0) {
      await invoke('delete_file_abs', { path: absPath })
    }
  } catch { /* ignore */ }
}

/** Derives a display name from a project file path.
 *  - `.../<name>/project.sninja` or `project.db` → `<name>` (folder layout)
 *  - `.../<name>.sninja` or `.../<name>.db` → `<name>` (standalone file) */
export function projectNameFromDbPath(dbPath: string): string {
  const parts = dbPath.split(/[\\/]/).filter(Boolean)
  const file = parts[parts.length - 1] ?? dbPath
  const lower = file.toLowerCase()
  if (lower === PROJECT_BASENAME_SNINJA || lower === PROJECT_BASENAME_DB) {
    return parts.length >= 2 ? (parts[parts.length - 2] ?? dbPath) : dbPath
  }
  return file.replace(/\.(sninja|db)$/i, '')
}
