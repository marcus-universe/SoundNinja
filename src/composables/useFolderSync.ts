/**
 * Keeps a folder project and its folder together while the main window is
 * open: watches the folder, carries out what the board changes, and says so
 * when the folder cannot be reached.
 *
 * The work itself is the project store's (`syncFolder`); this decides when
 * it is due. For any other kind of project nothing here does anything.
 */
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { watch } from 'vue'
import { useAppStore } from '~/stores/app'
import { useProjectStore } from '~/stores/project'
import { sameFilePath } from '~/utils/osName'
import type { Listen } from '~/utils/tauriEvents'
import type { Teardown } from '~/utils/teardown'

/**
 * A change on the board reaches the folder after this pause, so that a drag
 * across the board is one move on disk and not twenty.
 */
const SETTLE_MS = 250

/** Call during setup: the wording of what it reports comes from the component's i18n. */
export function useFolderSync() {
  const { t } = useI18n()
  const appStore = useAppStore()
  const projectStore = useProjectStore()

  function sync(scan: boolean) {
    if (!projectStore.folderRoot) return
    projectStore.syncFolder({ scan }).catch((e) => console.error('Failed to sync the project folder', e))
  }

  /** Starts watching. Everything started here ends with `teardown`. */
  async function start(teardown: Teardown, listen: Listen): Promise<void> {
    // The backend watches one project at a time: this one, and the folders
    // on other disks it links to.
    teardown.add(watch(
      () => [projectStore.folderRoot, projectStore.folderLinks] as const,
      ([root]) => {
        invoke('folder_watch', { root }).catch((e) => console.error('Failed to watch the project folder', e))
      },
      { immediate: true },
    ))
    teardown.add(() => { void invoke('folder_watch', { root: null }).catch(() => {}) })

    // Board → folder. With autosave on, the save that follows a change does
    // this as well; whichever comes first finds the work, the other nothing.
    let timer: ReturnType<typeof setTimeout> | null = null
    teardown.add(watch(() => projectStore._changeSeq, () => {
      if (!projectStore.folderRoot) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        sync(false)
      }, SETTLE_MS)
    }))
    teardown.add(() => { if (timer) clearTimeout(timer) })

    // Folder → board.
    await listen<string>('folder_changed', (e) => {
      const root = projectStore.folderRoot
      if (root && typeof e?.payload === 'string' && sameFilePath(e.payload, root)) sync(true)
    })
    // A share or a stick may not report changes at all: look when the user
    // comes back from the file manager.
    try {
      teardown.add(await getCurrentWindow().onFocusChanged(({ payload: focused }) => {
        if (focused) sync(true)
      }))
    } catch {
      // No window to ask (a test): the watcher alone will do.
    }

    teardown.add(watch(() => projectStore.folderUnreadable, (unreadable, was) => {
      if (unreadable && !was) appStore.setErrorActive(t('folderProject.unreadable'))
    }))
    teardown.add(watch(() => projectStore.folderSyncError, (error) => {
      if (error) appStore.setErrorActive(`${t('folderProject.failed')}\n\n${error}`)
    }))
  }

  return { start }
}
