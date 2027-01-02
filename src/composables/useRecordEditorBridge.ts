/**
 * The main window's side of the Record Editor.
 *
 * The editor runs in a window of its own and has no project open. It asks
 * this window which tabs and groups there are, and hands back finished clips
 * to be put on the board, or the new version of a sound that is there.
 */
import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { useAppStore } from '~/stores/app'
import { useProjectStore } from '~/stores/project'
import { boardTabNames } from '~/utils/boardLayout'
import type { SoundFile } from '~/utils/db'
import { audioDisplayName } from '~/utils/importReview'
import { requestStop } from '~/utils/boardCommands'
import { splitPath } from '~/utils/clipFiles'
import { answerSoundEdits, versionName, type SoundReplace, type SoundReplaced } from '~/utils/soundEdit'
import type { RecordContext, RecordImport, RecordImported } from '~/utils/recordImport'
import type { Listen } from '~/utils/tauriEvents'

/** Call during setup; `listenToRecordEditor` then starts answering the editor window. */
export function useRecordEditorBridge() {
  const { t } = useI18n()
  const appStore = useAppStore()
  const projectStore = useProjectStore()

  function context(): RecordContext {
    const groups = [...projectStore.separators].sort((a, b) => a.position - b.position)
    return {
      currentTab: appStore.currentTab,
      tabs: boardTabNames(projectStore.configFile).map((name) => ({
        name,
        groups: groups.filter((g) => g.tab === name).map((g) => ({ id: g.id, name: g.name?.trim() ?? '' })),
      })),
      ownsSounds: !!projectStore.folderRoot,
    }
  }

  async function takeIn({ clips, tab, group, groupName }: RecordImport): Promise<void> {
    const position = projectStore.configFile.files.length
    const sounds = clips.map((clip, i) => ({
      name: clip.name.trim() || audioDisplayName(clip.path) || t('recordEditor.defaultRecordingName', { count: position + i + 1 }),
      path: clip.path,
      // The store gives the sound its id.
      id: '',
      volume: 1,
      tabs: tab === 'All' ? ['All'] : ['All', tab],
      active: false,
      index: position + i,
      tabIndexes: {},
    } satisfies SoundFile))
    projectStore.addFiles(sounds, { tab, group, groupName })
    if (!projectStore.folderRoot) return

    // The project copies the clips into its folder. Once the board names the
    // copy, the file the editor wrote is of no more use.
    await projectStore.syncFolder()
    const inUse = new Set(projectStore.configFile.files.map((f) => f.path))
    for (const { path } of clips) {
      if (!inUse.has(path)) await invoke('delete_file_abs', { path }).catch(() => {})
    }
  }

  /**
   * Gives a button the audio the editor wrote, as one undo step. The project
   * gets a copy: in a folder project it goes into the folder and the old file
   * to the trash, in any other one next to the old file, which stays.
   */
  async function replace({ soundId, session, path }: SoundReplace): Promise<SoundReplaced> {
    const at = () => (projectStore._sessionId === session ? projectStore.configFile.files.findIndex((f) => f.id === soundId) : -1)
    const sound = projectStore.configFile.files[at()]
    if (!sound) return { name: '', gone: true }

    // Undo tells the versions of a sound apart by the names of their files.
    const taken = new Set([projectStore.configFile, ...projectStore.keptBoards()]
      .flatMap((board) => board.files.map((f) => splitPath(f.path).file.toLowerCase())))
    const { folder, file } = splitPath(projectStore.folderRoot ? path : sound.path)
    const old = projectStore.folderRoot ? splitPath(sound.path).file : file
    let copy = ''
    do {
      const name = versionName(old, taken)
      taken.add(name.toLowerCase())
      copy = folder + name
    } while (await invoke<boolean>('path_exists_abs', { path: copy }))
    await invoke('copy_file_to_abs', { src: path, dst: copy })

    // The board may have changed while the file was written.
    const index = at()
    if (index >= 0) requestStop(soundId)
    const done = index >= 0 && projectStore.replaceSoundPath(index, copy)
    if (done) await projectStore.syncFolder()
    if (!projectStore.configFile.files.some((f) => f.path === copy)) await invoke('delete_file_abs', { path: copy }).catch(() => {})
    return done ? { name: sound.name } : { name: '', gone: true }
  }

  function listenToRecordEditor(listen: Listen): void {
    answerSoundEdits(listen)
    listen<SoundReplace>('record_replace', async (e) => {
      const answer = await replace(e.payload).catch((error): SoundReplaced => {
        console.error('Failed to replace a sound', error)
        return { name: '', error: String(error) }
      })
      await emit('record_replaced', answer).catch(() => {})
    })

    const tellContext = () => { emit('record_context', context()).catch(() => {}) }
    listen('record_request_context', tellContext)

    listen<RecordImport>('record_import', async (e) => {
      const order = e?.payload
      if (!order?.clips?.length) return
      const answer: RecordImported = { count: order.clips.length }
      try {
        await takeIn(order)
      } catch (error) {
        console.error('Failed to import recordings', error)
        answer.error = String(error)
      }
      await emit('record_imported', answer).catch(() => {})
      tellContext()
    })
  }

  return { listenToRecordEditor }
}
