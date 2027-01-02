<template>
  <SettingsSection sub="stems" :title="$t('settings.performance.stems')" heading="search">
    <SettingRow
      v-slot="{ labelId, describedBy }"
      :label="$t('settings.performance.stemsModel')"
      :hint="hint"
      keywords="RoFormer Demucs"
      layout="stacked"
    >
      <div v-if="available" class="model-cards" role="radiogroup" :aria-labelledby="labelId" :aria-describedby="describedBy">
        <ModelCard
          v-for="model in models"
          :key="model.id"
          :model="model"
          :name="`${uid}-model`"
          :checked="model.id === chosen?.id"
          :description="describeStemsModel(model, t, locale)"
          :loading="model.id === loading"
          :percent="percent"
          :busy="!!loading"
          @pick="pick(model)"
          @install="load(model.id)"
          @cancel="invoke('cancel_stems_model_download')"
          @remove="drop(model.id)"
        />
      </div>
      <span v-else class="settings-hint">{{ $t('settings.performance.stemsUnavailable') }}</span>
      <p v-if="error" class="dialog-error" role="alert">{{ error }}</p>
    </SettingRow>

    <template v-if="available && hardware">
      <SettingRow
        :label="$t('settings.performance.stemsDevice')"
        :hint="hardware.hasCard ? $t('settings.performance.stemsDeviceHint') : $t('settings.performance.stemsNoCard')"
        keywords="GPU CPU"
        layout="field"
      >
        <UISelect
          :model-value="hardware.hasCard ? appSettings.stemsDevice : 'cpu'"
          :options="devices"
          :disabled="!hardware.hasCard"
          @update:model-value="appSettings.setStems('stemsDevice', String($event))"
        />
      </SettingRow>

      <SettingRow
        v-if="chosen && card && appSettings.stemsDevice !== 'cpu'"
        :label="$t('settings.performance.stemsCard', { model: chosen.label })"
        :hint="card.text"
      >
        <button v-if="card.again" type="button" class="settings-btn settings-btn--nowrap" @click="tryAgain">
          {{ $t('settings.performance.stemsCardAgain') }}
        </button>
      </SettingRow>

      <SettingRow
        :label="$t('settings.performance.stemsThreads')"
        :hint="$t('settings.performance.stemsThreadsHint')"
        keywords="CPU"
        layout="field"
      >
        <UISelect
          :model-value="String(Math.min(appSettings.stemsThreads, hardware.cores))"
          :options="threads"
          @update:model-value="appSettings.setStems('stemsThreads', String($event))"
        />
      </SettingRow>
    </template>
  </SettingsSection>
</template>

<script setup lang="ts">
/** Choice and download of the model for stem separation, and what it computes on. */
import { invoke } from '@tauri-apps/api/core'
import { describeStemsModel, type StemsHardware, type StemsModel } from '~/utils/stemsModels'
import { createListen } from '~/utils/tauriEvents'
import { createTeardown } from '~/utils/teardown'

const { t, locale } = useI18n()
const appStore = useAppStore()
const appSettings = useAppSettingsStore()
const { available, models, chosen, loading, percent, refresh, install, remove } = useStemsModels()
const uid = useId()
const error = ref('')
const hardware = ref<StemsHardware | null>(null)

const hint = computed(() => {
  if (!available.value) return t('settings.performance.stemsUnavailableHint')
  return chosen.value?.ready ? t('settings.performance.stemsModelHint') : t('settings.performance.stemsNeedsModel')
})

const devices = computed(() => [
  { value: 'auto', label: t('settings.performance.stemsDeviceAuto') },
  { value: 'gpu', label: t('settings.performance.stemsDeviceGpu') },
  { value: 'cpu', label: t('settings.performance.stemsDeviceCpu') },
])

const threads = computed(() => {
  const { cores, usualThreads } = hardware.value!
  return [
    { value: '0', label: t('settings.performance.stemsThreadsAuto', { count: usualThreads }) },
    ...Array.from({ length: cores }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
  ]
})

/** What is known about the graphics card with the chosen model. */
const card = computed(() => {
  const notes = hardware.value?.hasCard ? hardware.value.models.find((model) => model.id === chosen.value?.id) : undefined
  if (!notes) return null
  const seconds = (pace: number | null) => pace == null
    ? '–'
    : new Intl.NumberFormat(locale.value, { style: 'unit', unit: 'second', maximumSignificantDigits: 2 }).format(pace)
  const text = {
    untried: () => t('settings.performance.stemsCardUntried'),
    right: () => t('settings.performance.stemsCardRight', { card: seconds(notes.cardPace), processor: seconds(notes.processorPace) }),
    wrong: () => t('settings.performance.stemsCardWrong'),
    failed: () => t('settings.performance.stemsCardFailed'),
    slow: () => t('settings.performance.stemsCardSlow'),
    crashed: () => t('settings.performance.stemsCardCrashed'),
  }[notes.card ?? 'untried']()
  return { text, again: !!notes.card }
})

async function look() {
  // The Record Editor may have switched the model.
  await Promise.all([refresh(), appSettings.reloadStems()])
  if (available.value) hardware.value = await invoke<StemsHardware>('get_stems_hardware')
}

function refreshAll() {
  look().catch((e) => console.error('Stem separation could not be looked at', e))
}

/** One that is not there cannot be used: whoever picks it wants to have it. */
function pick(model: StemsModel) {
  return model.ready ? appSettings.setStems('stemsModel', model.id) : load(model.id)
}

async function load(id: string) {
  if (loading.value) return
  error.value = ''
  try {
    if (await install(id)) await appSettings.setStems('stemsModel', id)
  } catch (e) {
    error.value = t('settings.performance.modelFailed', { error: String(e) })
  }
}

async function drop(id: string) {
  error.value = ''
  try {
    await remove(id)
  } catch (e) {
    error.value = String(e)
  }
}

async function tryAgain() {
  error.value = ''
  try {
    await invoke('forget_stems_card')
    await look()
  } catch (e) {
    error.value = String(e)
  }
}

const teardown = createTeardown()
const listen = createListen(teardown)
onMounted(() => {
  refreshAll()
  void listen<number>('stems_model_progress', (e) => {
    percent.value = Math.min(100, Math.round(Number(e.payload) || 0))
  })
})
onBeforeUnmount(() => teardown.run())
watch(() => appStore.activeOverlay, (overlay) => { if (overlay === 'settings') refreshAll() })
</script>
