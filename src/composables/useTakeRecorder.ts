/** Recording a take in the Record Editor: start, stop, and what there is to see meanwhile. */
import { invoke } from '@tauri-apps/api/core'
import { useAppSettingsStore } from '~/stores/appSettings'
import { formatLostSeconds } from '~/utils/audioAlerts'
import type { Listen } from '~/utils/tauriEvents'

const POLL_MS = 80
/** Parts of the take the backend sums up for each picture of it. */
const LIVE_PARTS = 1500

export type TakeRecorder = ReturnType<typeof useTakeRecorder>

/** Call during setup. `onDeviceLost` runs when the input is gone and the take has to end. */
export function useTakeRecorder(onDeviceLost: () => void) {
  const { t, locale } = useI18n()
  const appSettings = useAppSettingsStore()

  const recording = ref(false)
  const level = ref(0)
  const duration = ref(0)
  const peaks = shallowRef<number[]>([])
  /** What went wrong with the take. Kept until the next one starts. */
  const notes = ref<string[]>([])

  function note(text: string) {
    if (!notes.value.includes(text)) notes.value.push(text)
  }

  let timer: ReturnType<typeof setInterval> | undefined
  let asking = false
  async function look() {
    // A window nobody sees needs no picture, and one question at a time is enough.
    if (asking || document.hidden) return
    asking = true
    try {
      const [seconds, data] = await invoke<[number, number[]]>('get_live_record_peaks', {
        buckets: LIVE_PARTS, startSec: 0, endSec: null,
      })
      if (!recording.value) return
      duration.value = seconds
      peaks.value = data
    } catch {
      // The next one may work.
    } finally {
      asking = false
    }
  }

  function end() {
    clearInterval(timer)
    recording.value = false
    level.value = 0
    duration.value = 0
    peaks.value = []
  }

  async function start() {
    notes.value = []
    await invoke('start_recording', {
      deviceName: appSettings.inputSource || 'default',
      hostName: appSettings.inputHost || null,
      loopback: !!appSettings.inputLoopback,
    })
    recording.value = true
    timer = setInterval(look, POLL_MS)
  }

  /**
   * Ends the take and gives back its file. When that fails (nothing was
   * captured, the disk is full) the backend has ended it all the same.
   */
  async function stop(): Promise<string> {
    clearInterval(timer)
    try {
      return await invoke<string>('stop_recording')
    } finally {
      end()
    }
  }

  async function listenTo(listen: Listen) {
    await Promise.all([
      listen<number>('record_level', (e) => {
        if (recording.value) level.value = Math.min(1, Number(e.payload) || 0)
      }),
      // The microphone was unplugged or switched off: nothing more will come.
      // What the take has so far is kept.
      listen('record_device_lost', () => {
        if (!recording.value) return
        note(t('recordEditor.deviceLost'))
        onDeviceLost()
      }),
      // Sent while a recording is stopped, when the machine could not keep up
      // at some point and the take has gaps.
      listen<number>('record_dropped', (e) => {
        const seconds = Number(e.payload)
        if (seconds > 0) note(t('recordEditor.audioLost', { count: formatLostSeconds(seconds, locale.value) }))
      }),
    ])
  }

  onScopeDispose(() => {
    clearInterval(timer)
    if (recording.value) invoke('stop_recording').catch(() => {})
  })

  return { recording, level, duration, peaks, notes, start, stop, listenTo }
}
