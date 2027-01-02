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

      <SettingsStems v-if="!isRemote" />

      <SettingsSpeech v-if="!isRemote" />
    </SettingsSubtabs>
  </section>
</template>

<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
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

onMounted(syncFromStore)
</script>
