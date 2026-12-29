/**
 * Pause and repeat of what is playing, for everything that can ask for it:
 * the player bar and MIDI controllers. The backend is asked what plays, so
 * this works with the player hidden too. What it changes comes back to the
 * windows as `playing_changed`.
 */
import { invoke } from '@tauri-apps/api/core'
import type { PlayingInfo } from '~/components/Section/PlayingList.vue'
import { useProjectStore } from '~/stores/project'

async function playing(): Promise<PlayingInfo[]> {
  return (await invoke<PlayingInfo[]>('get_playing_sounds')) ?? []
}

/** Pauses what plays, or goes on with it when all of it is paused. False when nothing plays. */
export async function togglePlayPause(): Promise<boolean> {
  const now = await playing()
  if (!now.length) return false
  await invoke(now.every((p) => p.paused) ? 'resume_all' : 'pause_all')
  return true
}

/** Switches repeat of the sound that plays, and remembers it for that sound. False when nothing plays. */
export async function toggleLoop(): Promise<boolean> {
  const first = (await playing())[0]
  if (!first) return false
  const looping = !first.looping
  await invoke('set_playing_loop', { looping, soundPath: first.path })
  useProjectStore().setSoundLoopByPath(first.path, looping)
  return true
}
