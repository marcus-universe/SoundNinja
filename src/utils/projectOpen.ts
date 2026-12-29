import { invoke } from '@tauri-apps/api/core'
import {
  copyProject, inspectProject, isProjectChanged, restoreProjectBackup,
  PROJECT_FORMAT_VERSION, type ProjectInspect,
} from '~/utils/db'
import { isCopyCancelled, runProjectOp } from '~/utils/projectSession'
import { folderNeeds, freeFolder, suggestFolder } from '~/utils/projectFolder'
import { dirOf, joinOsPath, pathSegments } from '~/utils/pathPortability'
import { projectNameFromDbPath } from '~/utils/projects'
import { sameFilePath } from '~/utils/osName'
import { tt } from '~/utils/tt'
import { useAppStore } from '~/stores/app'
import { useAppSettingsStore } from '~/stores/appSettings'
import { isEditedDuringOpen, useProjectStore, type OpenOptions } from '~/stores/project'
import { useProjectActivityStore } from '~/stores/projectActivity'

function isFolderLayout(dbPath: string): boolean {
  return /^project\.(sninja|db)$/i.test(pathSegments(dbPath).pop() ?? '')
}

/**
 * Free path for a copy next to the original, in a folder of its own.
 * `<projects>/Board/project.sninja` → `<projects>/Board_<suffix>/project.sninja`
 * `<dir>/Board.sninja` → `<dir>/Board_<suffix>/project.sninja`
 */
export async function siblingCopyPath(dbPath: string, suffix: string): Promise<string> {
  const inOwn = isFolderLayout(dbPath)
  const dir = inOwn ? dirOf(dirOf(dbPath)) : dirOf(dbPath)
  const name = inOwn
    ? pathSegments(dirOf(dbPath)).pop() ?? 'Project'
    : (pathSegments(dbPath).pop() ?? 'project').replace(/\.(sninja|db)$/i, '')
  return joinOsPath(await freeFolder(dir, `${name}_${suffix}`), 'project.sninja')
}

/**
 * If the board has unsaved changes, save them (autosave) or ask.
 * False means the user cancelled and the caller must not switch projects.
 */
export async function settleUnsavedChanges(): Promise<boolean> {
  const projectStore = useProjectStore()
  const appStore = useAppStore()
  if (!projectStore.dirty || !projectStore.currentProjectPath) return true
  let choice = 'save'
  if (!projectStore.autosave) {
    choice = await appStore.askChoice({
      title: tt('dialog.unsavedTitle'),
      message: tt('dialog.unsavedMessage'),
      cancelId: 'cancel',
      choices: [
        { id: 'save', label: tt('dialog.save') },
        { id: 'discard', label: tt('dialog.discard'), danger: true },
        { id: 'cancel', label: tt('dialog.cancel') },
      ],
    })
  }
  if (choice === 'cancel') return false
  if (choice === 'discard') {
    await projectStore.discardChanges()
    return true
  }
  try {
    // The user waits for this save: what they asked for comes after it.
    await useProjectActivityStore().manualSave(() => projectStore.persistNow(), { blocking: true })
    return true
  } catch (e) {
    // The file changed underneath: that has its own question.
    if (isProjectChanged(e)) return resolveSaveConflict()
    // Never trap the user behind a save that keeps failing: offer a way on.
    const next = await appStore.askChoice({
      title: tt('common.failedSaveProject'),
      message: e instanceof Error ? e.message : String(e),
      cancelId: 'cancel',
      choices: [
        { id: 'discard', label: tt('dialog.discard'), danger: true },
        { id: 'cancel', label: tt('dialog.cancel') },
      ],
    })
    if (next !== 'discard') return false
    await projectStore.discardChanges()
    return true
  }
}

let conflictFlow: Promise<boolean> | null = null

/**
 * A save was refused because the project file was changed by something else
 * (a second window, a sync tool, a restored backup). Ask what should happen
 * and do it. Resolves true when file and board agree again, false when the
 * user put the decision off; the board then stays unsaved.
 *
 * Several callers during one conflict share one question.
 */
export function resolveSaveConflict(): Promise<boolean> {
  conflictFlow ??= askAboutConflict().finally(() => { conflictFlow = null })
  return conflictFlow
}

async function askAboutConflict(): Promise<boolean> {
  const projectStore = useProjectStore()
  const appStore = useAppStore()
  const path = projectStore.currentProjectPath
  if (!path) return false
  const choice = await appStore.askChoice({
    title: tt('project.conflictTitle'),
    message: tt('project.conflictMessage'),
    cancelId: 'cancel',
    choices: [
      { id: 'copy', label: tt('project.conflictCopy'), hint: tt('project.conflictCopyHint') },
      { id: 'overwrite', label: tt('project.conflictOverwrite'), hint: tt('project.conflictOverwriteHint'), danger: true },
      { id: 'reload', label: tt('project.conflictReload'), hint: tt('project.conflictReloadHint') },
      { id: 'cancel', label: tt('dialog.cancel') },
    ],
  })
  try {
    // Both are saves the user just asked for, and the copy is one to wait for.
    const activity = useProjectActivityStore()
    if (choice === 'overwrite') {
      await activity.manualSave(() => projectStore.persistNow({ force: true }))
      return true
    }
    if (choice === 'copy') {
      const target = await siblingCopyPath(path, 'copy')
      await activity.manualSave(() => projectStore.saveAs(target, undefined, { toFolder: { link: false } }), { blocking: true })
      await useAppSettingsStore().touchRecent(target, projectNameFromDbPath(target)).catch(() => {})
      return true
    }
    if (choice === 'reload') {
      return await openProjectFlow(path, { discardEdits: true })
    }
  } catch (e) {
    if (isCopyCancelled(e)) return false
    console.error('Failed to resolve the save conflict', e)
    appStore.setErrorActive(`${tt('common.failedSaveProject')}\n\n${e instanceof Error ? e.message : String(e)}`)
  }
  return false
}

/**
 * Deal with a project file that is not simply there and readable.
 *
 * Only a file that is positively damaged may be replaced by its backup, and
 * only after asking. One that is locked or unreadable right now says nothing
 * about its content: it is reported and left exactly as it is.
 *
 * Returns the state of the file to open, with `restored` naming where the
 * damaged file was put when the backup took its place. Null: the user
 * cancelled.
 */
async function settleFileStatus(
  dbPath: string,
  info: ProjectInspect,
  create: boolean,
): Promise<{ info: ProjectInspect; restored: string | null } | null> {
  const appStore = useAppStore()
  switch (info.status) {
    case 'missing':
      if (create) break
      throw new Error(tt('project.missingMessage', { path: dbPath }))
    case 'locked':
      throw new Error(tt('project.lockedMessage'))
    case 'unreadable':
      throw new Error(tt('project.unreadableMessage', { error: info.error ?? '' }).trim())
    case 'damaged': {
      if (!info.hasBackup) throw new Error(tt('project.damagedNoBackup'))
      const choice = await appStore.askChoice({
        title: tt('project.damagedTitle'),
        message: tt('project.damagedMessage'),
        cancelId: 'cancel',
        choices: [
          { id: 'restore', label: tt('project.damagedRestore') },
          { id: 'cancel', label: tt('dialog.cancel') },
        ],
      })
      if (choice !== 'restore') return null
      let damagedPath: string
      try {
        // Queued with saves: nothing may write the file while it is swapped.
        damagedPath = (await runProjectOp('restore', () => restoreProjectBackup(dbPath))).damagedPath
      } catch (e) {
        throw new Error(
          `${tt('project.restoreFailed')}\n\n${e instanceof Error ? e.message : String(e)}`,
          { cause: e },
        )
      }
      // The backup is in place by now and the damaged file was moved: from
      // here on every way out has to say so, and where the damaged file is.
      const after = await inspectProject(dbPath).catch((e: unknown) => {
        throw new Error(tt('project.restoredUnusable', { path: damagedPath }), { cause: e })
      })
      if (after.status !== 'ok' && after.status !== 'new') {
        throw new Error(tt('project.restoredUnusable', { path: damagedPath }))
      }
      return { info: after, restored: damagedPath }
    }
    default:
      break
  }
  return { info, restored: null }
}

/** What to open for a path the user picked, and how. */
interface OpenTarget {
  path: string
  /** The project becomes a folder project where it is. */
  folder?: boolean
  /** The project gets a folder of its own; `path` is only read. */
  saveTo?: { target: string; link: boolean }
}

/**
 * Decide what to open for `dbPath`.
 *
 * A project is a folder: the file, its sounds and its images. One that is a
 * single file (made by an older version) gets a folder of its own, after
 * asking where. The old file stays as it is, so it keeps working with the
 * old version. A project from a NEWER build is only ever opened as a copy:
 * this build would drop what it does not understand when saving.
 *
 * Returns null when the user cancelled, or when `ask` is false and there
 * would be something to ask.
 */
async function resolveOpenTarget(
  dbPath: string,
  info: ProjectInspect,
  opts: { ask: boolean; saveTo?: OpenTarget['saveTo'] },
): Promise<OpenTarget | null> {
  const appStore = useAppStore()
  // Nothing stored yet: nothing to convert.
  if (!info.exists || info.isNew) return { path: dbPath }

  const version = info.formatVersion
  if (version != null && version > PROJECT_FORMAT_VERSION) {
    if (!opts.ask) return null
    const choice = await appStore.askChoice({
      title: tt('project.newerTitle'),
      message: tt('project.newerMessage', { version: info.appVersion || '?' }),
      cancelId: 'cancel',
      choices: [
        { id: 'copy', label: tt('project.newerCopy') },
        { id: 'cancel', label: tt('dialog.cancel') },
      ],
    })
    if (choice !== 'copy') return null
    if (info.folderSync && !opts.saveTo) {
      return { path: dbPath, saveTo: { target: await siblingCopyPath(dbPath, 'copy'), link: false } }
    }
  }
  if (opts.saveTo) return { path: dbPath, saveTo: opts.saveTo }

  if (info.folderSync) {
    // Written by an older build: the file as it was stays beside it.
    if (version == null || version < PROJECT_FORMAT_VERSION) await copyProject(dbPath, `${dbPath}.pre-upgrade.bak`)
    return { path: dbPath }
  }
  // Nothing to copy or link in an empty project, so nothing to ask either.
  if (info.soundCount === 0) {
    if (isFolderLayout(dbPath)) return { path: dbPath, folder: true }
    const { dir, name } = await suggestFolder(dbPath)
    return { path: dbPath, saveTo: { target: joinOsPath(dir, name, 'project.sninja'), link: false } }
  }
  if (!opts.ask) return null

  const known = useAppSettingsStore().convertedProjects?.[dbPath]
  if (known && await invoke<boolean>('path_exists_abs', { path: known })) {
    const choice = await appStore.askChoice({
      title: tt('projectFolder.againTitle'),
      message: tt('projectFolder.againMessage', { path: dirOf(known) }),
      cancelId: 'cancel',
      choices: [
        { id: 'open', label: tt('projectFolder.againOpen'), hint: tt('projectFolder.againOpenHint') },
        { id: 'new', label: tt('projectFolder.againNew'), hint: tt('projectFolder.againNewHint') },
        { id: 'cancel', label: tt('dialog.cancel') },
      ],
    })
    if (choice === 'open') return { path: known }
    if (choice !== 'new') return null
  }
  const [place, needs] = await Promise.all([suggestFolder(dbPath), folderNeeds(dbPath)])
  const choice = await appStore.askProjectFolder({ src: dbPath, ...place, needs })
  return choice && { path: dbPath, saveTo: choice }
}

/** How often an open starts over because the open project was edited meanwhile. */
const OPEN_ATTEMPTS = 3

/** Options of `openProjectFlow`. */
export interface OpenFlowOptions {
  /**
   * Save / ask about unsaved changes of the current project before anything
   * else. Default true; false when the caller just did. Changes made after
   * that are settled before the project is replaced either way.
   */
  settleUnsaved?: boolean
  /**
   * Unsaved changes of the current project are to be dropped, without
   * asking: the user chose to reload the project from disk.
   */
  discardEdits?: boolean
  /** The path is that of a new project: no file there is expected, not an error. */
  create?: boolean
  /** With `create`: the new project keeps its tabs and sounds as folders and files next to it. */
  folder?: boolean
  /** The project gets a folder of its own there, without asking where (an archive that was unpacked). */
  saveTo?: { target: string; link: boolean }
  /** False: a project that has to be asked about is not opened. */
  ask?: boolean
}

/**
 * The one way a project gets opened from the UI: settle unsaved changes,
 * check what state the file is in, give an old project its folder, load,
 * remember it as recent, and point out anything that needs attention
 * (restored backup, recovered board, missing sound files).
 *
 * Returns false when the user cancelled. Throws when the project cannot be
 * opened; the project that was open before then stays open, unchanged.
 */
export async function openProjectFlow(dbPath: string, opts: OpenFlowOptions = {}): Promise<boolean> {
  const projectStore = useProjectStore()
  const appStore = useAppStore()
  const appSettings = useAppSettingsStore()

  let discard = !!opts.discardEdits
  if (!discard && opts.settleUnsaved !== false && !(await settleUnsavedChanges())) return false

  const settled = await settleFileStatus(dbPath, await inspectProject(dbPath), !!opts.create)
  if (!settled) return false
  // Set once the user was told that the backup took the file's place.
  let restoreTold = false
  // The project that is open was itself damaged on disk and has just been
  // replaced by its backup. This window still holds it as it was before the
  // damage, which is often the newer of the two: the user says which one
  // goes on. Putting the question off keeps what is on screen.
  const open = projectStore.currentProjectPath
  if (settled.restored != null && open && sameFilePath(open, dbPath)) {
    restoreTold = true
    const choice = await appStore.askChoice({
      title: tt('project.recoveredTitle'),
      message: tt('project.restoredOpenMessage', { path: settled.restored }),
      cancelId: 'keep',
      choices: [
        { id: 'keep', label: tt('project.restoredKeepWindow'), hint: tt('project.restoredKeepWindowHint') },
        { id: 'backup', label: tt('project.restoredLoadBackup'), hint: tt('project.restoredLoadBackupHint') },
      ],
    })
    if (choice !== 'backup') {
      // Written over the backup that was just put in place; that one stays
      // available as the project's `.bak`.
      await useProjectActivityStore().manualSave(() => projectStore.persistNow({ force: true }))
      return true
    }
    discard = true
  }
  // A backup that was put in place stays in place, whatever happens next:
  // the user must hear about it, and where the damaged file went.
  const tellAboutRestore = async () => {
    if (settled.restored == null || restoreTold) return
    restoreTold = true
    await appStore.askChoice({
      title: tt('project.recoveredTitle'),
      message: tt('project.restoredBackup', {
        count: settled.info.soundCount ?? 0,
        path: settled.restored,
      }).trim(),
      cancelId: 'ok',
      choices: [{ id: 'ok', label: tt('dialog.ok') }],
    })
  }
  let target: OpenTarget | null
  try {
    target = await resolveOpenTarget(dbPath, settled.info, { ask: opts.ask !== false, saveTo: opts.saveTo })
  } catch (e) {
    await tellAboutRestore()
    throw e
  }
  if (!target) {
    await tellAboutRestore()
    return false
  }

  // The questions above and the loading below take time, and the board of
  // the project still open stays usable. A change made to it in that time is
  // settled like any other before the project is replaced.
  for (let attempt = 1; ; attempt++) {
    if (!discard && !(await settleUnsavedChanges())) {
      await tellAboutRestore()
      return false
    }
    try {
      const how: OpenOptions = {
        create: !!opts.create,
        discardEdits: discard,
        ...(opts.folder || target.folder ? { folder: true } : {}),
        ...(target.saveTo ? { saveTo: target.saveTo } : {}),
      }
      await projectStore.openProject(target.path, how)
      break
    } catch (e) {
      if (isCopyCancelled(e)) {
        await tellAboutRestore()
        return false
      }
      if (isEditedDuringOpen(e) && attempt < OPEN_ATTEMPTS) continue
      await tellAboutRestore()
      if (isEditedDuringOpen(e)) throw new Error(tt('project.editedWhileOpening'), { cause: e })
      throw e
    }
  }
  try {
    const opened = target.saveTo?.target ?? target.path
    await appSettings.touchRecent(opened, projectNameFromDbPath(opened))
    if (target.saveTo && !opts.saveTo) await appSettings.rememberConverted(dbPath, opened)
  } catch (e) {
    // Opening is the primary action; a recents failure must not abort it.
    console.error('Failed to update recent projects', e)
  }

  const report = projectStore.lastOpenReport
  if (settled.restored != null) {
    if (!restoreTold) {
      await appStore.askChoice({
        title: tt('project.recoveredTitle'),
        message: tt('project.restoredBackup', {
          count: projectStore.configFile.files.length,
          path: settled.restored,
        }).trim(),
        cancelId: 'ok',
        choices: [{ id: 'ok', label: tt('dialog.ok') }],
      })
    }
  } else if (settled.info.journalRecovered) {
    await appStore.askChoice({
      title: tt('project.recoveredTitle'),
      message: tt('project.journalRecovered'),
      cancelId: 'ok',
      choices: [{ id: 'ok', label: tt('dialog.ok') }],
    })
  }
  if (report.recovered) {
    await appStore.askChoice({
      title: tt('project.recoveredTitle'),
      message: tt(
        report.recovered === 'snapshot' ? 'project.recoveredSnapshot' : 'project.recoveredBackup',
        { count: projectStore.configFile.files.length },
      ),
      cancelId: 'ok',
      choices: [{ id: 'ok', label: tt('dialog.ok') }],
    })
  }

  await projectStore.validateSoundPaths()
  if (projectStore.missingPaths.length) appStore.setRelinkActive(true)
  return true
}

/**
 * "New project": asks for a folder and makes it a folder project, with the
 * project file, `sounds` and `gifs` in it. Sounds that are in its `sounds`
 * folder already show up on the board. A folder that holds a project is
 * opened as that project; nothing in it is replaced.
 *
 * Returns false when the user cancelled. Throws like `openProjectFlow`.
 */
export async function newProjectInFolderFlow(startIn?: string): Promise<boolean> {
  const { pickProjectFolder, projectFilesIn } = await import('~/utils/projects')
  const folder = await pickProjectFolder(startIn)
  if (!folder) return false
  const candidates = projectFilesIn(folder)
  for (const file of candidates) {
    const found = await inspectProject(file)
    if (found.exists && !found.isNew) return openProjectFlow(file)
  }
  return openProjectFlow(candidates[0]!, { create: true, folder: true })
}
