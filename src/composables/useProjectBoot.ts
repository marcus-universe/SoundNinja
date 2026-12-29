/**
 * Which project the app starts with, and how a new one comes about.
 *
 * The app never runs without an open project: there would be nothing to save
 * a change to. So the start falls back step by step until one is open.
 */
import { invoke } from '@tauri-apps/api/core'
import { BaseDirectory, readTextFile, rename } from '@tauri-apps/plugin-fs'
import { useAppStore } from '~/stores/app'
import { useAppSettingsStore } from '~/stores/appSettings'
import { useProjectStore } from '~/stores/project'
import { inspectProject } from '~/utils/db'
import { errorText } from '~/utils/errorText'
import { legacyToProjectConfig } from '~/utils/legacyConfig'
import { sameFilePath } from '~/utils/osName'
import { openProjectFlow } from '~/utils/projectOpen'
import { createProjectFolder, listProjects, projectNameFromDbPath, safeProjectName } from '~/utils/projects'

/** The project a fresh install starts with. A folder name, so not translated. */
const DEFAULT_PROJECT = 'Default'

/** Call during setup: the wording of what it reports comes from the component's i18n. */
export function useProjectBoot() {
  const { t } = useI18n()
  const appStore = useAppStore()
  const appSettings = useAppSettingsStore()
  const projectStore = useProjectStore()

  /** `base`, or `base 2`, `base 3`… : the first name no project folder has yet. */
  async function freeProjectName(base: string): Promise<string> {
    const existing = await listProjects(appSettings.projectsPath)
    const names = new Set(existing.map((p) => safeProjectName(p.name).toLowerCase()))
    let name = base
    let n = 2
    while (names.has(safeProjectName(name).toLowerCase())) name = `${base} ${n++}`
    return name
  }

  /** Opens a new, empty project under a name that is still free. */
  async function createFreshProject(): Promise<void> {
    const name = await freeProjectName(t('common.newProject'))
    const dbPath = await createProjectFolder(appSettings.projectsPath, name)
    await openProjectFlow(dbPath, { settleUnsaved: false, create: true, folder: true })
  }

  /**
   * Brings the board of a version before projects over into a project file.
   * Resolves true when that project is open now.
   */
  async function importLegacyConfig(): Promise<boolean> {
    try {
      const text = await readTextFile('config.json', { baseDir: BaseDirectory.AppData })
      const config = legacyToProjectConfig(JSON.parse(text))
      // Into the Default project when that is still free, never over a project
      // that is there: the old config stays what it was, an import.
      let dbPath = await createProjectFolder(appSettings.projectsPath, DEFAULT_PROJECT)
      const there = await inspectProject(dbPath)
      if (there.exists && !there.isNew) {
        dbPath = await createProjectFolder(appSettings.projectsPath, await freeProjectName(DEFAULT_PROJECT))
      }
      try {
        // The sounds stay where they are: a start is no time to copy gigabytes.
        await projectStore.importConfig(config, dbPath, { folder: { link: true } })
      } catch (e) {
        // Nothing was switched over and the old file is untouched. Startup goes
        // on with an empty project, so this has to be said: it is not tried
        // again once that project is the last one opened.
        console.error('Failed to bring over the old config', e)
        appStore.setErrorActive(`${t('project.legacyImportFailed')}\n\n${errorText(e, t('common.unknownError'))}`)
        return false
      }
      await appSettings.touchRecent(dbPath, projectNameFromDbPath(dbPath))
      // Prevent re-migration on future launches.
      try {
        await rename('config.json', 'config.migrated.json', {
          oldPathBaseDir: BaseDirectory.AppData,
          newPathBaseDir: BaseDirectory.AppData,
        })
      } catch { /* non-critical */ }
      return true
    } catch {
      // No old config, or one that cannot be read: nothing to bring over.
      return false
    }
  }

  /**
   * Opens the project that stands in for one that did not open: always the
   * same, so a file that stays out of reach does not add a project at every
   * start. A fresh one only when that is not to be had either.
   */
  async function openStandIn(report: (e: unknown) => void): Promise<void> {
    try {
      const standIn = await createProjectFolder(appSettings.projectsPath, t('common.newProject'))
      if (await openProjectFlow(standIn, { settleUnsaved: false, create: true, folder: true, ask: false })) return
    } catch (e) {
      report(e)
    }
    await createFreshProject()
  }

  /** Opens the project the app starts with. Throws only when no project at all could be opened. */
  async function openStartupProject(): Promise<void> {
    // 1. Re-open the last project when it still exists.
    const last = appSettings.lastProjectPath
    // In use by another program, unreadable, damaged without a backup: say so
    // and go on, so the app does not run without a project to save to.
    const report = (e: unknown) => {
      console.error('Failed to open a project at startup', e)
      appStore.setErrorActive(`${t('common.failedOpenProject')}\n\n${errorText(e, t('common.unknownError'))}`)
    }
    let tried = false
    let declined = false
    if (last) {
      try {
        if (await invoke<boolean>('path_exists_abs', { path: last })) {
          tried = true
          if (await openProjectFlow(last, { settleUnsaved: false })) return
          // Said no to giving it a folder: something to work with, and the choice of another.
          declined = true
        }
      } catch (e) {
        report(e)
      }
    }
    // 2. First launch after upgrade: migrate the old AppData config.json.
    if (!last && await importLegacyConfig()) return
    if (declined) {
      await openStandIn(report)
      appStore.setSelectProjectActive(true)
      return
    }
    // 3. Otherwise open/create the Default project.
    const dbPath = await createProjectFolder(appSettings.projectsPath, DEFAULT_PROJECT)
    if (!(tried && last && sameFilePath(dbPath, last))) {
      try {
        if (await openProjectFlow(dbPath, { settleUnsaved: false, create: true, folder: true })) return
      } catch (e) {
        report(e)
      }
    }
    // 4. The Default project itself did not open.
    await openStandIn(report)
  }

  return { createFreshProject, openStartupProject }
}
