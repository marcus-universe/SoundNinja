/** The recording that is being edited. The audio itself stays in the backend (`audio/dsp.rs`). */
import { invoke } from '@tauri-apps/api/core'

/** What the backend says about it after each step. */
export interface SessionInfo {
  session_id: string
  sample_rate: number
  channels: number
  duration_secs: number
  can_undo: boolean
  can_redo: boolean
}

export type EditSession = ReturnType<typeof useEditSession>

/** Call during setup. */
export function useEditSession() {
  const info = shallowRef<SessionInfo | null>(null)
  /** Counts the changes, for what shows the audio. */
  const revision = ref(0)
  /** It is neither in a file nor in the list the way it is now. */
  const unsaved = ref(false)

  const id = computed(() => info.value?.session_id ?? null)
  const duration = computed(() => info.value?.duration_secs ?? 0)

  /** `fromBoard`: a sound that is there already, and may be a long one. */
  async function load(path: string, { fromBoard = false } = {}) {
    info.value = await invoke<SessionInfo>('load_edit_session', { path, checkMemory: fromBoard })
    revision.value++
    unsaved.value = !fromBoard
  }

  /** Runs a command that changes the audio. */
  async function edit(command: string, args: Record<string, unknown> = {}) {
    if (!id.value) return
    info.value = await invoke<SessionInfo>(command, { sessionId: id.value, ...args })
    revision.value++
    unsaved.value = true
  }

  function close() {
    info.value = null
    unsaved.value = false
  }

  // The backend holds the decoded audio and its undo steps until it is told
  // that nobody needs them any longer.
  function release(sessionId: string | null) {
    if (sessionId) invoke('close_edit_session', { sessionId }).catch(() => {})
  }
  watch(id, (_next, before) => release(before))
  onScopeDispose(() => release(id.value))

  return { info, id, duration, revision, unsaved, load, edit, close }
}
