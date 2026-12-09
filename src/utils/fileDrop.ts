import { getCurrentWebview } from '@tauri-apps/api/webview'
import { useAppStore } from '~/stores/app'
import { presentImportPaths } from '~/utils/importDrop'
import type { Teardown } from '~/utils/teardown'

/**
 * Files and folders dragged onto the window from the system.
 *
 * Tauri reports these itself, with real paths; the browser's own drop events
 * only carry file contents. While something hovers over the window the drop
 * overlay shows, and a drop goes to the import review.
 */
export function watchFileDrop(teardown: Teardown): void {
  const appStore = useAppStore()
  getCurrentWebview().onDragDropEvent((event) => {
    const drag = event.payload
    if (drag.type === 'enter' || drag.type === 'over') {
      appStore.setDropActive(true)
    } else if (drag.type === 'leave') {
      appStore.setDropActive(false)
    } else if (drag.type === 'drop') {
      appStore.setDropActive(false)
      if (drag.paths.length) void presentImportPaths(drag.paths)
    }
  }).then((unlisten) => teardown.add(unlisten)).catch(() => {})
}
