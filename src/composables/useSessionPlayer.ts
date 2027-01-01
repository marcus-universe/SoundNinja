/** Listening to the recording in the Record Editor, and its playhead. */
import { invoke } from '@tauri-apps/api/core'
import { useAppSettingsStore } from '~/stores/appSettings'
import type { Listen } from '~/utils/tauriEvents'
import type { TimeRange } from '~/utils/waveView'
import type { EditSession } from '~/composables/useEditSession'

export type SessionPlayer = ReturnType<typeof useSessionPlayer>

/** Call during setup. With a selection, playing from inside it ends at its end. */
export function useSessionPlayer(session: EditSession, selection: Ref<TimeRange | null>) {
  const appSettings = useAppSettingsStore()
  const playhead = ref(0)
  const state = ref<'stopped' | 'playing' | 'paused'>('stopped')
  const playing = computed(() => state.value === 'playing')

  /** Where stopping goes back to. */
  let cue = 0
  /** Where this run ends. */
  let end = 0
  /** Place and time the running part started at. */
  let from = 0
  let since = 0
  let frame = 0
  /** Counts the starts; an answer to an older one is dropped. */
  let run = 0
  /** The playhead was moved while paused, so going on means starting anew. */
  let moved = false

  function tick() {
    playhead.value = Math.min(end, from + (performance.now() - since) / 1000)
    if (playhead.value < end) frame = requestAnimationFrame(tick)
    else rest(cue)
  }

  function roll(start: number) {
    cancelAnimationFrame(frame)
    from = start
    since = performance.now()
    state.value = 'playing'
    frame = requestAnimationFrame(tick)
  }

  function rest(at: number) {
    cancelAnimationFrame(frame)
    state.value = 'stopped'
    playhead.value = at
  }

  async function play(start = playhead.value) {
    if (!session.id.value) return
    const duration = session.duration.value
    const range = selection.value
    // At the end of the selection or of the recording there is nothing left
    // to hear: that plays it from its start.
    const first = range && Math.abs(start - range.end) < 0.02 ? range.start : start >= duration - 0.02 ? 0 : start
    const mine = ++run
    end = range && first >= range.start - 0.001 && first < range.end - 0.02 ? range.end : duration
    cue = first
    await appSettings.applyAudioVolume()
    await invoke('preview_session', {
      sessionId: session.id.value,
      deviceName: appSettings.outputSource || 'default',
      hostName: appSettings.outputHost || null,
      startSec: first,
      endSec: end,
    })
    if (mine === run) roll(first)
  }

  async function pause() {
    if (!playing.value) return
    cancelAnimationFrame(frame)
    state.value = 'paused'
    moved = false
    await invoke('pause_preview')
  }

  async function resume() {
    if (moved) return play()
    await invoke('resume_preview')
    roll(playhead.value)
  }

  function toggle() {
    return playing.value ? pause() : state.value === 'paused' ? resume() : play()
  }

  /** Back to where playing started; once more, to the beginning. */
  async function stop() {
    run++
    const wasStopped = state.value === 'stopped'
    rest(wasStopped ? 0 : cue)
    if (!wasStopped) await invoke('stop_preview').catch(() => {})
  }

  /** Puts the playhead somewhere. While it plays, it goes on from there. */
  async function seek(time: number) {
    const at = Math.min(Math.max(0, time), session.duration.value)
    if (playing.value) return play(at)
    playhead.value = at
    moved = true
  }

  function reset() {
    run++
    cue = 0
    if (state.value !== 'stopped') invoke('stop_preview').catch(() => {})
    rest(0)
  }

  function listenTo(listen: Listen) {
    // The output failed. What it says is shown by the editor.
    return listen('sound_error', () => {
      if (state.value !== 'stopped') rest(cue)
    })
  }

  watch(session.duration, (duration) => {
    if (playhead.value > duration) playhead.value = duration
  })
  onScopeDispose(() => {
    cancelAnimationFrame(frame)
    if (state.value !== 'stopped') invoke('stop_preview').catch(() => {})
  })

  return { playhead, state, playing, play, pause, toggle, stop, seek, reset, listenTo }
}
