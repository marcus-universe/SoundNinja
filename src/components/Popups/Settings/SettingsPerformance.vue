<template>
  <section>
    <h2 class="settings-content__title">{{ $t('settings.tabs.performance') }}</h2>

    <SettingsSubtabs tab="performance" :label="$t('settings.tabs.performance')">
      <SettingsSection sub="cache" :title="$t('settings.performance.cache')" heading="search">
        <SettingRow
          v-slot="{ labelId, describedBy }"
          :label="$t('settings.performance.cacheMaxSize')"
          :hint="$t('settings.performance.cacheMaxSizeHint')"
          layout="field"
          project
        >
          <div class="settings-unit-input">
            <input
              v-model.number="cacheMaxSizeMib"
              type="number"
              class="settings-input"
              min="32"
              max="4096"
              inputmode="numeric"
              :aria-labelledby="labelId"
              :aria-describedby="describedBy"
              @change="onCacheConfig"
            >
            <span class="settings-unit-label" aria-hidden="true">MiB</span>
          </div>
        </SettingRow>

        <SettingRow
          v-slot="{ labelId, describedBy }"
          :label="$t('settings.performance.cacheMaxEntry')"
          :hint="$t('settings.performance.cacheMaxEntryHint')"
          layout="field"
          project
        >
          <div class="settings-unit-input">
            <input
              v-model.number="cacheMaxEntryMib"
              type="number"
              class="settings-input"
              min="1"
              max="500"
              inputmode="numeric"
              :aria-labelledby="labelId"
              :aria-describedby="describedBy"
              @change="onCacheConfig"
            >
            <span class="settings-unit-label" aria-hidden="true">MiB</span>
          </div>
        </SettingRow>

        <SettingRow :label="$t('settings.performance.cacheStatus')" :hint="cacheStatsText">
          <button type="button" class="settings-btn settings-btn--nowrap" @click="onClearCache">
            {{ $t('settings.performance.clearCache') }}
          </button>
        </SettingRow>

        <SettingRow :label="$t('settings.performance.gifsnapCache')" :hint="$t('settings.performance.gifsnapCacheHint')">
          <button type="button" class="settings-btn settings-btn--nowrap" @click="onClearGifsnapCache">
            {{ $t('settings.performance.clearGifsnapCache') }}
          </button>
        </SettingRow>

        <SettingRow
          :label="$t('settings.performance.preloadGifs')"
          :hint="$t('settings.performance.preloadGifsHint')"
          project
        >
          <UICheckbox v-model="preloadGifs" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection v-if="!isRemote" sub="stems" :title="$t('settings.performance.stems')" heading="search">
        <SettingRow :label="$t('settings.performance.stemsModel')" :hint="stemsModelHint" layout="stacked">
          <div v-if="stemsDownloading" class="stems-progress">
            <UIProgress :value="stemsPct" :label="$t('recordEditor.stemsDownloading')" />
            <span class="settings-hint">{{ $t('recordEditor.stemsDownloading') }} {{ stemsPct }}%</span>
          </div>
          <div class="settings-row">
            <button
              v-if="stemsAvailable && !stemsModelReady"
              type="button"
              class="settings-btn settings-btn--nowrap"
              @click="stemsDownloading ? onCancelStemsModel() : onInstallStemsModel()"
            >
              {{ stemsDownloading ? $t('settings.performance.stemsCancel') : $t('settings.performance.stemsInstall') }}
            </button>
            <span v-else-if="stemsModelReady" class="settings-hint">{{ $t('settings.performance.stemsInstalled') }}</span>
            <span v-else class="settings-hint">{{ $t('settings.performance.stemsUnavailable') }}</span>
          </div>
        </SettingRow>
      </SettingsSection>

      <SettingsSpeech v-if="!isRemote" />
    </SettingsSubtabs>
  </section>
</template>

<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { clearGifsnapCache } from '~/utils/gifsnap'
import { isRemote } from '~/utils/runtime'

const { t } = useI18n()
const appStore = useAppStore()
const projectStore = useProjectStore()
const appSettings = useAppSettingsStore()

const cacheMaxSizeMib = ref(256)
const cacheMaxEntryMib = ref(128)
const preloadGifs = projectSetting('preloadGifs', offUnlessOn)
const cacheStatsText = ref('')
const stemsAvailable = ref(false)
const stemsModelReady = ref(false)
const stemsModelLabel = ref('BS-RoFormer')
const stemsModelSize = ref('~158 MB')
const stemsDownloading = ref(false)
const stemsDownloadPct = ref<number | null>(null)
let unlistenStemsPct: UnlistenFn | null = null

const stemsPct = computed(() => Math.max(0, Math.min(100, Math.round(stemsDownloadPct.value ?? 0))))

const stemsModelHint = computed(() => {
  if (!stemsAvailable.value) return t('settings.performance.stemsUnavailableHint')
  if (stemsModelReady.value) {
    return t('settings.performance.stemsInstalledHint', {
      model: stemsModelLabel.value,
      size: stemsModelSize.value,
    })
  }
  return t('settings.performance.stemsInstallHint', {
    model: stemsModelLabel.value,
    size: stemsModelSize.value,
  })
})

async function refreshStemsStatus() {
  try {
    const s = await invoke<{
      available: boolean
      modelReady: boolean
      modelLabel: string
      modelSizeHint: string
    }>('get_stems_status')
    stemsAvailable.value = !!s.available
    stemsModelReady.value = !!s.modelReady
    stemsModelLabel.value = s.modelLabel || 'BS-RoFormer'
    stemsModelSize.value = s.modelSizeHint || '~158 MB'
  } catch {
    stemsAvailable.value = false
    stemsModelReady.value = false
  }
}

async function onInstallStemsModel() {
  if (!stemsAvailable.value || stemsDownloading.value) return
  stemsDownloading.value = true
  stemsDownloadPct.value = 0
  try {
    await invoke('ensure_stems_model')
    await refreshStemsStatus()
  } catch (e) {
    const msg = String(e ?? '')
    if (!msg.toLowerCase().includes('cancel')) console.error(e)
  } finally {
    stemsDownloading.value = false
    stemsDownloadPct.value = null
  }
}

async function onCancelStemsModel() {
  try {
    await invoke('cancel_stems_model_download')
  } catch (e) {
    console.error(e)
  }
}

async function refreshCacheStats() {
  try {
    const stats = await invoke<{ cached_count: number; total_size_bytes: number }>('get_cache_stats')
    const usedMib = (stats.total_size_bytes / 1048576).toFixed(1)
    cacheStatsText.value = t('settings.performance.cacheStatsText', { count: stats.cached_count, size: usedMib })
  } catch {
    cacheStatsText.value = ''
  }
}

async function onCacheConfig() {
  const maxSize = Math.max(32, Math.min(4096, Number(cacheMaxSizeMib.value) || 256))
  // One sound cannot take more than the whole cache: the backend caps it
  // the same way, and the field should show what is applied.
  const maxEntry = Math.max(1, Math.min(500, maxSize, Number(cacheMaxEntryMib.value) || 128))
  cacheMaxSizeMib.value = maxSize
  cacheMaxEntryMib.value = maxEntry
  projectStore.setCacheConfig(maxSize, maxEntry)
  try {
    await invoke('set_cache_config', { maxSizeMib: maxSize, maxEntryMib: maxEntry })
  } catch (e) {
    console.error('set_cache_config failed', e)
  }
  await refreshCacheStats()
}

async function onClearCache() {
  try {
    await invoke('clear_sound_cache')
    await refreshCacheStats()
  } catch (e) {
    console.error('clear_sound_cache failed', e)
  }
}

async function onClearGifsnapCache() {
  try {
    await clearGifsnapCache()
  } catch (e) {
    console.error('clearGifsnapCache failed', e)
  }
}

async function syncFromStore() {
  if (!appSettings.loaded) await appSettings.load()
  cacheMaxSizeMib.value = projectStore.configFile?.settings?.cacheMaxSizeMib ?? 256
  cacheMaxEntryMib.value = projectStore.configFile?.settings?.cacheMaxEntryMib ?? 128
  try {
    await invoke('set_cache_config', {
      maxSizeMib: cacheMaxSizeMib.value,
      maxEntryMib: cacheMaxEntryMib.value,
    })
  } catch { /* not critical */ }
  await refreshCacheStats()
  await refreshStemsStatus()
}

watch(() => appStore.activeOverlay, async (val) => {
  if (val !== 'settings') return
  await syncFromStore()
})

watch(
  () => [
    projectStore.configFile?.settings?.cacheMaxSizeMib,
    projectStore.configFile?.settings?.cacheMaxEntryMib,
  ],
  () => {
    if (appStore.activeOverlay !== 'settings') return
    cacheMaxSizeMib.value = projectStore.configFile?.settings?.cacheMaxSizeMib ?? 256
    cacheMaxEntryMib.value = projectStore.configFile?.settings?.cacheMaxEntryMib ?? 128
  },
)

onMounted(async () => {
  await syncFromStore()
  unlistenStemsPct = await listen<number>('stems_model_progress', (e) => {
    if (!stemsDownloading.value) return
    stemsDownloadPct.value = Number(e.payload) || 0
  })
})

onBeforeUnmount(() => {
  if (unlistenStemsPct) unlistenStemsPct()
})
</script>
