/**
 * The main window's side of the Record Editor.
 *
 * The editor runs in a window of its own and has no project open. It asks
 * this window which tabs there are, and hands back each finished clip to be
 * put on the board.
 */
import { emit } from '@tauri-apps/api/event'
import { useAppStore } from '~/stores/app'
import { useJsonHandelingStore } from '~/stores/jsonHandeling'
import type { SoundFile } from '~/utils/db'
import { audioDisplayName } from '~/utils/importReview'
import type { Listen } from '~/utils/tauriEvents'

/** Payload of `record_import_sound`: a clip the editor saved to disk. */
interface RecordedClip {
  path?: unknown
  name?: unknown
  tabs?: unknown
}

/** Call during setup; `listenToRecordEditor` then starts answering the editor window. */
export function useRecordEditorBridge() {
  const { t } = useI18n()
  const appStore = useAppStore()
  const jsonStore = useJsonHandelingStore()

  function listenToRecordEditor(listen: Listen): void {
    listen('record_request_context', () => {
      emit('record_context', {
        currentTab: appStore.currentTab,
        tabList: (jsonStore.configFile?.tabList || []).map((tab) => tab.name),
      }).catch(() => {})
    })

    listen<RecordedClip>('record_import_sound', (e) => {
      const clip = e?.payload
      const path = clip?.path
      if (!path || typeof path !== 'string') return
      const tabs = Array.isArray(clip?.tabs) ? clip.tabs as string[] : ['All']
      const position = jsonStore.configFile.files.length
      // The name the user typed, else the file's, else "Recording 3".
      const typed = typeof clip?.name === 'string' ? clip.name.trim() : ''
      const name = typed || audioDisplayName(path) || t('recordEditor.defaultRecordingName', { count: position + 1 })
      // The store gives the sound its id.
      jsonStore.addFiles([{
        name,
        path,
        volume: 1,
        tabs,
        active: false,
        index: position,
        tabIndexes: {},
      } as SoundFile])
    })
  }

  return { listenToRecordEditor }
}
