/**
 * The models for stem separation: which there are, which is in use, and their
 * download from the settings. The state outlives the settings page, so a
 * download goes on when that is left.
 */
import { invoke } from '@tauri-apps/api/core'
import { chosenStemsModel, type StemsModel } from '~/utils/stemsModels'

interface StemsStatus {
  available: boolean
  models: StemsModel[]
  /** No model is there and nobody was asked yet. */
  canPrompt: boolean
}

/** This build has the engine. */
const available = ref(false)
const models = ref<StemsModel[]>([])
const canPrompt = ref(false)
/** Id of the model that is being downloaded. */
const loading = ref('')
const percent = ref(0)

export function useStemsModels() {
  const appSettings = useAppSettingsStore()

  const chosen = computed(() => chosenStemsModel(models.value, appSettings.stemsModel))

  async function refresh(): Promise<void> {
    // Without an answer there is no stem separation.
    const status = await invoke<StemsStatus | null>('get_stems_status').catch(() => null)
    available.value = !!status?.available
    models.value = status?.models ?? []
    canPrompt.value = !!status?.canPrompt
  }

  /** False when it was cancelled. */
  async function install(id: string): Promise<boolean> {
    loading.value = id
    percent.value = 0
    try {
      await invoke('ensure_stems_model', { model: id })
      return true
    } catch (e) {
      if (String(e) === 'cancelled') return false
      throw e
    } finally {
      loading.value = ''
      await refresh()
    }
  }

  async function remove(id: string): Promise<void> {
    try {
      await invoke('remove_stems_model', { model: id })
    } finally {
      await refresh()
    }
  }

  return { available, models, chosen, canPrompt, loading, percent, refresh, install, remove }
}
