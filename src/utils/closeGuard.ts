import { getCurrentWindow } from '@tauri-apps/api/window'
import { useJsonHandelingStore } from '~/stores/jsonHandeling'
import { settleUnsavedChanges } from '~/utils/projectOpen'
import { projectOpsBusy, whenProjectOpsIdle } from '~/utils/projectSession'
import type { Teardown } from '~/utils/teardown'

/**
 * Keeps the main window open until the project is safe on disk.
 *
 * Closing the window ends the process, and Quit in the native menu closes
 * the window too, so the close button, the system's close shortcut and Quit
 * all pass here. With unsaved changes it saves (autosave on) or asks (Save /
 * Discard / Cancel), and a save or project switch already under way is waited
 * for before the window goes.
 */
export function guardWindowClose(teardown: Teardown): void {
  const jsonStore = useJsonHandelingStore()
  const mainWindow = getCurrentWindow()
  // Set once the project is settled: the close that follows is our own.
  let allowClose = false
  // A second click on the close button while the first is still being dealt with.
  let closing = false

  mainWindow.onCloseRequested(async (event) => {
    // Nothing unsaved and nothing being written: let the window go.
    if (allowClose || (!jsonStore.dirty && !projectOpsBusy())) return
    event.preventDefault()
    if (closing) return
    closing = true
    try {
      // Autosave on: flush quietly. Off: Save / Discard / Cancel.
      if (!(await settleUnsavedChanges())) return
      // A save or a project switch still under way finishes first.
      await whenProjectOpsIdle()
      if (jsonStore.dirty && !(await settleUnsavedChanges())) return
      allowClose = true
      await mainWindow.destroy()
    } finally {
      closing = false
    }
  }).then((unlisten) => teardown.add(unlisten)).catch(() => {})
}
