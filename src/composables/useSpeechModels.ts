/**
 * The models for voice search: which there are, which is in use, and their
 * download. Shared by the settings and the microphone button. The state
 * outlives the settings page, so a download goes on when that is left.
 */
import { invoke } from '@tauri-apps/api/core'
import { chosenModel, type SpeechModel } from '~/utils/speechModels'

/** This build has the engines and this computer can run them. */
const available = ref(false)
const models = ref<SpeechModel[]>([])
/** Id of the model that is being downloaded. */
const loading = ref('')
const percent = ref(0)

export function useSpeechModels() {
  const appSettings = useAppSettingsStore()
  const { locale } = useI18n()

  const chosen = computed(() => chosenModel(models.value, appSettings.speechModel))

  async function refresh(): Promise<void> {
    const status = await invoke<{ available: boolean; models: SpeechModel[] }>('get_speech_status', { language: locale.value })
    available.value = status.available
    models.value = status.models
  }

  /** Downloads a model for the language of the app. False when it was cancelled. */
  async function install(id: string): Promise<boolean> {
    loading.value = id
    percent.value = 0
    try {
      await invoke('ensure_speech_model', { model: id, language: locale.value })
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
      await invoke('remove_speech_model', { model: id })
    } finally {
      await refresh()
    }
  }

  return { available, models, chosen, loading, percent, refresh, install, remove }
}
