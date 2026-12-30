<template>
  <SettingsSection sub="speech" :title="$t('settings.performance.speech')" heading="search">
    <SettingRow
      v-slot="{ labelId, describedBy }"
      :label="$t('settings.performance.speechModel')"
      :hint="hint"
      keywords="Whisper Moonshine"
      layout="stacked"
    >
      <div v-if="available" class="speech-models" role="radiogroup" :aria-labelledby="labelId" :aria-describedby="describedBy">
        <div v-for="model in models" :key="model.id" class="speech-model" :class="{ 'is-off': !model.speaks }">
          <label class="speech-model__pick">
            <input
              type="radio"
              :name="`${uid}-model`"
              :value="model.id"
              :checked="model.id === chosen?.id"
              :disabled="!model.speaks"
              @change="appSettings.setSpeechModel(model.id)"
            >
            <span class="speech-model__text">
              <span class="speech-model__name">
                {{ model.label }}
                <span v-if="model.recommended" class="setting-row__badge">{{ $t('settings.performance.speechRecommended') }}</span>
              </span>
              <span class="settings-hint">{{ describe(model) }}</span>
            </span>
          </label>
          <div v-if="model.id === loading" class="stems-progress">
            <UIProgress :value="percent" :label="$t('settings.performance.speechDownloading')" />
            <span class="settings-hint">{{ $t('settings.performance.speechDownloading') }} {{ percent }}%</span>
          </div>
          <div class="speech-model__actions">
            <button v-if="model.id === loading" type="button" class="settings-btn settings-btn--nowrap" @click="invoke('cancel_speech_model_download')">
              {{ $t('settings.performance.stemsCancel') }}
            </button>
            <button
              v-else-if="model.ready"
              type="button"
              class="settings-btn settings-btn--nowrap"
              :aria-label="`${$t('settings.performance.speechRemove')}: ${model.label}`"
              @click="drop(model.id)"
            >{{ $t('settings.performance.speechRemove') }}</button>
            <button
              v-else-if="model.speaks"
              type="button"
              class="settings-btn settings-btn--nowrap"
              :aria-label="`${$t('settings.performance.stemsInstall')}: ${model.label}`"
              :disabled="!!loading"
              @click="load(model.id)"
            >{{ $t('settings.performance.stemsInstall') }}</button>
            <button
              type="button"
              class="settings-btn settings-btn--nowrap"
              :aria-label="`${$t('settings.performance.speechSource')}: ${model.label}`"
              @click="invoke('open_external_url', { url: model.pageUrl })"
            >{{ $t('settings.performance.speechSource') }}</button>
          </div>
        </div>
      </div>
      <span v-else class="settings-hint">{{ $t('settings.performance.stemsUnavailable') }}</span>
      <p v-if="error" class="dialog-error" role="alert">{{ error }}</p>
    </SettingRow>
  </SettingsSection>
</template>

<script setup lang="ts">
/** Choice, download and removal of the model for voice search. The app comes without one. */
import { invoke } from '@tauri-apps/api/core'
import { megabytes, type SpeechModel } from '~/utils/speechModels'
import { createListen } from '~/utils/tauriEvents'
import { createTeardown } from '~/utils/teardown'

const { t, locale } = useI18n()
const appStore = useAppStore()
const appSettings = useAppSettingsStore()
const { available, models, chosen, loading, percent, refresh, install, remove } = useSpeechModels()
const uid = useId()
const error = ref('')

const hint = computed(() => {
  if (!available.value) return t('settings.performance.speechUnavailableHint')
  return chosen.value?.ready ? t('settings.performance.speechInstalledHint') : t('settings.performance.speechInstallHint')
})

function describe(model: SpeechModel): string {
  if (!model.speaks) return t('settings.performance.speechNotYourLanguage')
  const what = {
    'moonshine-small': t('settings.performance.speechMoonshineSmall'),
    'moonshine-tiny': t('settings.performance.speechMoonshineTiny'),
    'whisper-base': t('settings.performance.speechWhisper'),
  }[model.id]
  return [megabytes(model.bytes, locale.value), what].filter(Boolean).join(' · ')
}

async function look() {
  try {
    await refresh()
  } catch (e) {
    console.error('get_speech_status failed', e)
  }
}

async function load(id: string) {
  error.value = ''
  try {
    // Whoever downloads a model means to use it.
    if (await install(id)) await appSettings.setSpeechModel(id)
  } catch (e) {
    error.value = t('settings.performance.speechFailed', { error: String(e) })
  }
}

async function drop(id: string) {
  error.value = ''
  try {
    await remove(id)
    // Back to the suggestion, or to another one that is there.
    if (appSettings.speechModel === id) await appSettings.setSpeechModel('')
  } catch (e) {
    error.value = String(e)
  }
}

const teardown = createTeardown()
const listen = createListen(teardown)
onMounted(() => {
  void look()
  void listen<number>('speech_model_progress', (e) => {
    percent.value = Math.min(100, Math.round(Number(e.payload) || 0))
  })
})
onBeforeUnmount(() => teardown.run())
watch(() => appStore.activeOverlay, (overlay) => { if (overlay === 'settings') void look() })
// Each language has models of its own.
watch(locale, look)
</script>
