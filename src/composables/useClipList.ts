/**
 * The clips the Record Editor has set aside: each is a file of its own in the
 * app's data folder until it goes to the board, to another file or away.
 */
import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { freePath, splitPath, wavFileName } from '~/utils/clipFiles'
import { importOrder, type ImportChoice, type RecordContext, type RecordImport, type RecordImported } from '~/utils/recordImport'
import type { Listen } from '~/utils/tauriEvents'

export interface Clip {
  id: number
  name: string
  path: string
  duration: number
  selected: boolean
}

export type ClipList = ReturnType<typeof useClipList>

const key = (name: string) => name.trim().toLowerCase()

/** Call during setup. */
export function useClipList() {
  const clips = ref<Clip[]>([])
  let made = 0

  const selected = computed(() => clips.value.filter((clip) => clip.selected))

  /** Ids of the clips without a name, or with the one of another clip. */
  const badNames = computed(() => {
    const count = new Map<string, number>()
    for (const { name } of clips.value) count.set(key(name), (count.get(key(name)) ?? 0) + 1)
    return new Set(clips.value.filter(({ name }) => !key(name) || count.get(key(name))! > 1).map((clip) => clip.id))
  })

  /** A name no clip has yet: `plain` when it is free, or what `write` makes of a number. */
  function freshName(write: (count: number) => string, plain?: string): string {
    const taken = new Set(clips.value.map((clip) => key(clip.name)))
    if (plain && !taken.has(key(plain))) return plain
    let count = made + 1
    while (taken.has(key(write(count)))) count++
    return write(count)
  }

  /** Sets the recording, or a range of it, aside. */
  async function add(sessionId: string, name: string, startSec?: number, endSec?: number) {
    const info = await invoke<{ path: string; duration_secs: number }>('stage_session_clip', { sessionId, startSec, endSec })
    clips.value.push({ id: ++made, name, path: info.path, duration: info.duration_secs, selected: true })
  }

  async function remove(gone: Clip[]) {
    const ids = new Set(gone.map((clip) => clip.id))
    clips.value = clips.value.filter((clip) => !ids.has(clip.id))
    await Promise.all(gone.map(({ path }) => invoke('delete_file_abs', { path }).catch(() => {})))
  }

  // ── To the board ────────────────────────────────────────────────────────

  let answered: ((answer: RecordImported) => void) | null = null
  function listenTo(listen: Listen) {
    return listen<RecordImported>('record_imported', (e) => answered?.(e.payload))
  }

  /**
   * Puts clips on the board of the main window. Their files go to `folder`;
   * a project that keeps its sounds itself takes them from where they are.
   */
  async function importClips(
    wanted: Clip[], choice: ImportChoice, context: RecordContext, folder: string | null,
  ): Promise<RecordImport> {
    const taken = new Set<string>()
    const files: RecordImport['clips'] = []
    for (const clip of wanted) {
      // The file is called like the sound: the project's own copy keeps that name.
      const path = await freePath(folder ?? splitPath(clip.path).folder, wavFileName(clip.name), taken)
      files.push({ path: await invoke<string>('copy_file_to_abs', { src: clip.path, dst: path }), name: clip.name.trim() })
    }
    const order = importOrder(files, choice, context.tabs)
    const answer = await new Promise<RecordImported>((resolve, reject) => {
      answered = resolve
      emit('record_import', order).catch(reject)
    }).finally(() => { answered = null })
    if (answer.error) throw answer.error
    await remove(wanted)
    return order
  }

  return { clips, selected, badNames, freshName, add, remove, importClips, listenTo }
}
