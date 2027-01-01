/**
 * The stem separation the Record Editor started, as its progress bar shows
 * it: what it is at, how far it is, how long the rest takes, and stopping it.
 */
import { invoke } from '@tauri-apps/api/core'
import type { Listen } from '~/utils/tauriEvents'
import { formatSpan, stemsShown, stemsStatusLine, type StemsProgress } from '~/utils/stemsStatus'

/** How often the bar moves between two events. */
const TICK_MS = 250

export type StemsWork = ReturnType<typeof useStemsWork>

/** Call during setup. */
export function useStemsWork() {
  const { t, locale } = useI18n()
  const running = ref(false)
  const stopping = ref(false)
  const last = shallowRef<StemsProgress | null>(null)
  const since = ref(0)
  let arrived = 0
  let timer: ReturnType<typeof setInterval> | undefined

  const shown = computed(() => (last.value ? stemsShown(last.value, since.value) : { percent: null, secondsLeft: null }))

  const label = computed(() => {
    if (stopping.value) return t('recordEditor.stemsStopping')
    const line = last.value && stemsStatusLine(last.value)
    if (!line) return t('recordEditor.stemsPreparing')
    return 'key' in line ? t(line.key) : line.text
  })

  const timeLeft = computed(() => {
    const seconds = shown.value.secondsLeft
    if (seconds != null) return t('recordEditor.stemsTimeLeft', { time: formatSpan(seconds, locale.value) })
    return last.value?.stage === 'infer' ? t('recordEditor.stemsEstimating') : ''
  })

  /** Follows the backend from the moment `work` starts until it is through, however it ends. */
  async function follow<T>(work: () => Promise<T>): Promise<T> {
    last.value = null
    stopping.value = false
    running.value = true
    timer = setInterval(() => { since.value = (performance.now() - arrived) / 1000 }, TICK_MS)
    try {
      return await work()
    } finally {
      running.value = false
      clearInterval(timer)
    }
  }

  async function stop() {
    stopping.value = true
    // The model may still be on its way.
    await Promise.allSettled([invoke('cancel_split'), invoke('cancel_stems_model_download')])
  }

  /** Every window hears these events; only work that was started here counts. */
  function start(listen: Listen) {
    return listen<StemsProgress>('stems_progress', (e) => {
      if (!running.value || !e.payload) return
      last.value = e.payload
      arrived = performance.now()
      since.value = 0
    })
  }

  onScopeDispose(() => clearInterval(timer))

  return { running, stopping, percent: computed(() => shown.value.percent), label, timeLeft, follow, stop, start }
}
