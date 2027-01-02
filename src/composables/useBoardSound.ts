/** The sound of the board that is open in the Record Editor, and putting its new version on the button. */
import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import type { EditSession } from '~/composables/useEditSession'
import type { SoundEdit, SoundReplace, SoundReplaced } from '~/utils/soundEdit'
import type { Listen } from '~/utils/tauriEvents'

/** Call during setup. `onOffered` gets a sound the main window wants to have opened, each request once. */
export function useBoardSound(session: EditSession, onOffered: (sound: SoundEdit) => void) {
  const sound = shallowRef<SoundEdit | null>(null)
  /** The state of the session that is on the button. */
  const onBoard = ref(0)
  /** The button sounds different from what is in the editor. */
  const changed = computed(() => !!sound.value && session.revision.value !== onBoard.value)

  async function open(next: SoundEdit) {
    await session.load(next.path, { fromBoard: true })
    sound.value = next
    onBoard.value = session.revision.value
  }

  function close() {
    sound.value = null
  }

  let answered: ((answer: SoundReplaced) => void) | null = null

  /** Gives the button the audio as it is now. */
  async function replace(): Promise<SoundReplaced> {
    const { soundId, session: from } = sound.value!
    const revision = session.revision.value
    const { path } = await invoke<{ path: string }>('stage_session_clip', { sessionId: session.id.value })
    try {
      const answer = await new Promise<SoundReplaced>((resolve, reject) => {
        answered = resolve
        emit('record_replace', { soundId, session: from, path } satisfies SoundReplace).catch(reject)
      })
      if (answer.error) throw answer.error
      if (answer.gone) return answer
      onBoard.value = revision
      session.unsaved.value = false
      if (sound.value) sound.value = { ...sound.value, name: answer.name }
      return answer
    } finally {
      answered = null
      await invoke('delete_file_abs', { path }).catch(() => {})
    }
  }

  let last = ''
  async function listenTo(listen: Listen) {
    await Promise.all([
      listen<SoundReplaced>('record_replaced', (e) => answered?.(e.payload)),
      listen<SoundEdit>('record_edit', (e) => {
        const next = e.payload
        if (!next?.path || next.request === last) return
        last = next.request
        emit('record_edit_taken', next.request).catch(() => {})
        onOffered(next)
      }),
    ])
    await emit('record_request_edit').catch(() => {})
  }

  return { sound, changed, open, close, replace, listenTo }
}
