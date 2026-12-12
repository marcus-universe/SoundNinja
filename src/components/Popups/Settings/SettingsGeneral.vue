<template>
  <section>
    <h2 class="settings-content__title">{{ $t('settings.tabs.general') }}</h2>

    <SettingsSubtabs tab="general" :label="$t('settings.tabs.general')">
      <SettingsSection sub="general">
        <SettingRow :label="$t('settings.general.language')" layout="field">
          <UISelect
            :model-value="String(locale)"
            :options="languageOptions"
            @update:model-value="pickLanguage"
          />
        </SettingRow>

        <SettingRow
          v-if="isRemote"
          :label="$t('settings.themeCreator.uiScale')"
          :hint="$t('settings.themeCreator.uiScaleHint')"
          layout="stacked"
        >
          <NumberSlider
            :label="$t('settings.themeCreator.uiScale')"
            :model-value="remoteScale"
            :min="0.5"
            :max="2"
            :step="0.01"
            :reset-value="1"
            @update:model-value="onRemoteScale"
          />
        </SettingRow>

        <SettingRow v-if="isRemote" :label="$t('remoteUi.keepAwake')" :hint="$t('remoteUi.keepAwakeHint')">
          <UICheckbox :model-value="keepAwake" @update:model-value="onWake" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection v-if="!isRemote" sub="saving" :title="$t('settings.general.saving')" heading="search">
        <SettingRow :label="$t('settings.general.autosave')" :hint="$t('settings.general.autosaveHint')">
          <UICheckbox v-model="autosave" />
        </SettingRow>

        <SettingRow v-if="autosave" :label="$t('settings.general.autosaveInterval')" layout="field">
          <UISelect
            :model-value="String(autosaveInterval)"
            :options="autosaveIntervalOptions"
            @update:model-value="(v) => (autosaveInterval = Number(v) || 0)"
          />
        </SettingRow>

        <SettingRow
          v-slot="{ labelId, describedBy }"
          :label="$t('settings.general.recentLimit')"
          :hint="$t('settings.general.recentLimitHint')"
        >
          <input
            type="number"
            class="settings-input settings-input--short"
            min="1"
            max="100"
            inputmode="numeric"
            :value="appSettings.recentLimit ?? 30"
            :aria-labelledby="labelId"
            :aria-describedby="describedBy"
            @change="onRecentLimit"
          />
        </SettingRow>
      </SettingsSection>

      <SettingsSection sub="general" :title="$t('settings.general.updates')">
        <SettingRow
          :label="$t('settings.general.checkUpdatesOnStart')"
          :hint="$t('settings.general.checkUpdatesOnStartHint')"
        >
          <UICheckbox v-model="checkUpdatesOnStart" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection v-if="!isRemote" sub="integrations" :title="$t('settings.general.integrations')" heading="search">
        <SettingRow
          id="settings-klipy-api"
          v-slot="{ labelId, describedBy }"
          :label="$t('settings.general.klipyApiKey')"
          :hint="$t('settings.general.klipyApiKeyHint')"
          layout="stacked"
          keywords="GIF Klipy API"
        >
          <div class="settings-password-row">
            <input
              class="settings-input settings-input--wide"
              :type="klipyKeyVisible ? 'text' : 'password'"
              autocomplete="off"
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
              :placeholder="$t('settings.general.klipyApiKeyPlaceholder')"
              :value="appSettings.klipyApiKey || ''"
              :aria-labelledby="labelId"
              :aria-describedby="describedBy"
              @change="onKlipyApiKey"
            />
            <button
              type="button"
              class="settings-btn settings-btn--icon"
              :aria-pressed="klipyKeyVisible"
              :aria-label="klipyKeyVisible ? $t('settings.general.klipyHideKey') : $t('settings.general.klipyShowKey')"
              :title="klipyKeyVisible ? $t('settings.general.klipyHideKey') : $t('settings.general.klipyShowKey')"
              @click="klipyKeyVisible = !klipyKeyVisible"
            >
              <svg v-if="!klipyKeyVisible" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="settings-eye-icon" aria-hidden="true">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
              <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="settings-eye-icon" aria-hidden="true">
                <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
            </button>
          </div>
          <div class="settings-link-row">
            <button type="button" class="settings-link-btn" @click="openInSystemBrowser(KLIPY_DOCS_URL)">
              {{ $t('settings.general.klipyDocs') }}
            </button>
            <button type="button" class="settings-link-btn" @click="openInSystemBrowser(KLIPY_PARTNER_URL)">
              {{ $t('settings.general.klipyCreateKey') }}
            </button>
          </div>
        </SettingRow>
      </SettingsSection>
    </SettingsSubtabs>
  </section>
</template>

<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { AUTOSAVE_INTERVALS } from '~/stores/appSettings'
import { isAppLocale, type AppLocale } from '~/utils/locales'
import { KLIPY_DOCS_URL, KLIPY_PARTNER_URL, openInSystemBrowser } from '~/utils/openExternal'
import {
  applyUiScale,
  clampUiScale,
  isRemote,
  REMOTE_LOCALE_KEY,
  REMOTE_SCALE_KEY,
  REMOTE_WAKE_KEY,
  syncWakeLock,
} from '~/utils/runtime'

const { t, locale, locales: availableLocales, setLocale } = useI18n()
const appStore = useAppStore()
const appSettings = useAppSettingsStore()

const autosave = bindSetting(() => appSettings.autosave !== false, (v: boolean) => appSettings.setAutosave(v))
const autosaveInterval = bindSetting(
  () => appSettings.autosaveIntervalSec || 0,
  (v: number) => appSettings.setAutosaveIntervalSec(v),
)
const checkUpdatesOnStart = bindSetting(
  () => appSettings.checkUpdatesOnStart !== false,
  (v: boolean) => appSettings.setCheckUpdatesOnStart(v),
)
const klipyKeyVisible = ref(false)

const languageOptions = computed(() =>
  availableLocales.value.map((loc) => ({ value: String(loc.code), label: String(loc.name || loc.code) })),
)

const autosaveIntervalOptions = computed(() =>
  AUTOSAVE_INTERVALS.map((seconds) => ({
    value: String(seconds),
    label: seconds === 0
      ? t('settings.general.autosaveInstant')
      : seconds < 60
        ? t('settings.general.autosaveSeconds', { count: seconds })
        : t('settings.general.autosaveMinutes', { count: seconds / 60 }),
  })),
)

async function pickLanguage(value: string) {
  if (!isAppLocale(value)) return
  const next = value as AppLocale
  await setLocale(next)
  if (isRemote) {
    localStorage.setItem(REMOTE_LOCALE_KEY, next)
    return
  }
  await appSettings.setLocale(next)
  try {
    await invoke('rebuild_menu', { lang: next })
  } catch { /* not available in all envs */ }
}

async function onRecentLimit(e: Event) {
  const input = e.target as HTMLInputElement
  const n = Math.max(1, Math.min(100, Math.round(Number(input.value)) || 30))
  input.value = String(n)
  await appSettings.setRecentLimit(n)
}

async function onKlipyApiKey(e: Event) {
  await appSettings.setKlipyApiKey((e.target as HTMLInputElement).value)
}

// The phone UI keeps its scale and wake lock in the browser, not the app.
const remoteScale = ref(1)
const keepAwake = ref(false)

function onRemoteScale(value: number) {
  remoteScale.value = applyUiScale(value)
  localStorage.setItem(REMOTE_SCALE_KEY, String(remoteScale.value))
}

function onWake(value: boolean) {
  keepAwake.value = value
  localStorage.setItem(REMOTE_WAKE_KEY, value ? '1' : '0')
  syncWakeLock().catch(() => {})
}

// The GIF picker sends people here to enter a key.
function showKlipySection() {
  if (appStore.pendingSettingsSection !== 'klipyApi') return
  appStore.consumePendingSettingsSection()
  nextTick(() => {
    document.getElementById('settings-klipy-api')?.scrollIntoView({ block: 'center' })
  })
}

watch(() => appStore.pendingSettingsSection, showKlipySection)

onMounted(async () => {
  if (isRemote) {
    const stored = localStorage.getItem(REMOTE_SCALE_KEY)
    remoteScale.value = clampUiScale(stored != null ? Number(stored) : 1)
    applyUiScale(remoteScale.value)
    keepAwake.value = localStorage.getItem(REMOTE_WAKE_KEY) === '1'
    syncWakeLock().catch(() => {})
  } else if (!appSettings.loaded) {
    await appSettings.load()
  }
  showKlipySection()
})
</script>
