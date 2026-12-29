<template>
  <SettingsSection sub="speech" :title="$t('settings.performance.speech')" heading="search">
    <SettingRow :label="$t('settings.performance.speechModel')" :hint="hint" layout="stacked">
      <div v-if="percent !== null" class="stems-progress">
        <UIProgress :value="percent" :label="$t('settings.performance.speechDownloading')" />
        <span class="settings-hint">{{ $t('settings.performance.speechDownloading') }} {{ percent }}%</span>
      </div>
      <div class="settings-row">
        <span v-if="!status.available" class="settings-hint">{{ $t('settings.performance.stemsUnavailable') }}</span>
        <template v-else-if="status.modelReady">
          <span class="settings-hint">{{ $t('settings.performance.stemsInstalled') }}</span>
          <button type="button" class="settings-btn settings-btn--nowrap" @click="remove">
            {{ $t('settings.performance.speechRemove') }}
          </button>
        </template>
        <button v-else-if="percent === null" type="button" class="settings-btn settings-btn--nowrap" @click="install">
          {{ $t('settings.performance.stemsInstall') }}
        </button>
        <button v-else type="button" class="settings-btn settings-btn--nowrap" @click="invoke('cancel_speech_model_download')">
          {{ $t('settings.performance.stemsCancel') }}
        </button>
        <button
          v-if="status.available"
          type="button"
          class="settings-btn settings-btn--nowrap"
          @click="invoke('open_external_url', { url: status.modelPageUrl })"
        >{{ $t('settings.performance.speechSource') }}</button>
      </div>
      <p v-if="error" class="dialog-error" role="alert">{{ error }}</p>
    </SettingRow>
  </SettingsSection>
</template>

<script setup lang="ts">
/** Download and removal of the model for speech input. The app comes without it. */
import { invoke } from '@tauri-apps/api/core'
import { createListen } from '~/utils/tauriEvents'
import { createTeardown } from '~/utils/teardown'

const { t } = useI18n()
const appStore = useAppStore()

const status = ref({ available: false, modelReady: false, modelLabel: '', modelSizeHint: '', modelPageUrl: '' })
/** Of the download that is running, null without one. */
const percent = ref<number | null>(null)
const error = ref('')

const hint = computed(() => {
  if (!status.value.available) return t('settings.performance.speechUnavailableHint')
  const names = { model: status.value.modelLabel, size: status.value.modelSizeHint }
  return status.value.modelReady
    ? t('settings.performance.speechInstalledHint', names)
    : t('settings.performance.speechInstallHint', names)
})

async function refresh() {
  try {
    status.value = await invoke('get_speech_status')
  } catch (e) {
    console.error('get_speech_status failed', e)
  }
}

async function install() {
  error.value = ''
  percent.value = 0
  try {
    await invoke('ensure_speech_model')
  } catch (e) {
    if (String(e) !== 'cancelled') error.value = t('settings.performance.speechFailed', { error: String(e) })
  }
  percent.value = null
  await refresh()
}

async function remove() {
  error.value = ''
  try {
    await invoke('remove_speech_model')
  } catch (e) {
    error.value = String(e)
  }
  await refresh()
}

const teardown = createTeardown()
const listen = createListen(teardown)
onMounted(() => {
  void refresh()
  void listen<number>('speech_model_progress', (e) => {
    // Also picks up a download that was started before the page was left.
    const pct = Math.round(Number(e.payload) || 0)
    if (percent.value !== null || pct < 100) percent.value = Math.min(100, pct)
  })
})
onBeforeUnmount(() => teardown.run())
watch(() => appStore.activeOverlay, (overlay) => { if (overlay === 'settings') void refresh() })
</script>
