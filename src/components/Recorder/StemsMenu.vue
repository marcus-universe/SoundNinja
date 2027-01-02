<!--
  Separates voice and music, with the model that is chosen here or in the
  settings. Asks before a model is downloaded and when too little memory is
  free. Without the engine, or before a model is there, nothing is shown; macOS
  has no installer that fetches one, so there the button stays and offers the
  download.
-->
<template>
  <!-- Nothing is given back to the menu: it would stay open until the work is done. -->
  <Menu v-if="visible" @action="(mode) => { choose(mode) }" @update:open="(open) => { if (open) look() }">
    <MenuTrigger class="rec-btn rec-stems" :disabled="disabled">
      <Icons icon="stems" />
      {{ $t('recordEditor.stems') }}
    </MenuTrigger>
    <MenuContent>
      <MenuItem value="vocals">{{ $t('recordEditor.stemsVocals') }}</MenuItem>
      <MenuItem value="music">{{ $t('recordEditor.stemsMusic') }}</MenuItem>
      <MenuSeparator />
      <MenuRadioGroup :value="chosen?.id" @value-change="pick">
        <MenuGroupLabel>{{ $t('recordEditor.stemsModel') }}</MenuGroupLabel>
        <MenuRadioItem v-for="model in models" :key="model.id" :value="model.id">
          <MenuItemIndicator />
          {{ model.ready ? model.label : $t('recordEditor.stemsNotThere', { model: model.label }) }}
        </MenuRadioItem>
      </MenuRadioGroup>
    </MenuContent>
  </Menu>

  <DialogField v-if="short" :title="$t('recordEditor.stemsMemoryTitle')" @close="short = null">
    <p class="settings-hint">{{ $t('recordEditor.stemsMemoryHint', shortText) }}</p>
    <p class="settings-hint">{{ $t('recordEditor.stemsMemoryRisk') }}</p>
    <div class="rec-answers">
      <button class="settings-btn" type="button" autofocus @click="retry(false)">{{ $t('recordEditor.stemsMemoryRetry') }}</button>
      <button class="settings-btn settings-btn--warn" type="button" @click="retry(true)">{{ $t('recordEditor.stemsMemoryAnyway') }}</button>
      <button class="settings-btn" type="button" @click="short = null">{{ $t('recordEditor.cancel') }}</button>
    </div>
  </DialogField>

  <DialogField v-if="asking" :title="$t('recordEditor.stemsDownloadTitle')" @close="decline">
    <p class="settings-hint">{{ $t('recordEditor.stemsDownloadIntro') }}</p>
    <div class="model-cards" role="radiogroup" :aria-label="$t('recordEditor.stemsModel')">
      <div v-for="model in models" :key="model.id" class="model-card">
        <label class="model-card__pick">
          <input v-model="toGet" type="radio" :name="uid" :value="model.id" :disabled="model.ready">
          <span class="model-card__text">
            <span class="model-card__name">{{ model.label }}</span>
            <span class="settings-hint">{{ describeStemsModel(model, t, locale) }}</span>
          </span>
        </label>
        <a class="rec-link" href="#" @click.prevent="openInSystemBrowser(model.pageUrl)">{{ $t('settings.performance.modelSource') }}</a>
      </div>
    </div>
    <p class="settings-hint">{{ $t('recordEditor.stemsThirdParty') }}</p>
    <div class="rec-answers">
      <button class="settings-btn settings-btn--primary" type="button" autofocus @click="accept">{{ $t('recordEditor.stemsYes') }}</button>
      <button class="settings-btn" type="button" @click="decline">{{ $t('recordEditor.stemsNo') }}</button>
    </div>
  </DialogField>
</template>

<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { platform } from '@tauri-apps/plugin-os'
import {
  Menu, MenuContent, MenuGroupLabel, MenuItem, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger,
} from '@ui-sdk/vue/menu'
import { formatBytes } from '~/utils/formatBytes'
import { openInSystemBrowser } from '~/utils/openExternal'
import { describeStemsModel } from '~/utils/stemsModels'
import { stemsMemoryShort, type StemsMemory } from '~/utils/stemsStatus'

const props = defineProps<{
  disabled: boolean
  /**
   * Does the work with the editor locked: the download of a model first when
   * one is named, then the separation unless `mode` is null. Gives back what
   * it failed with.
   */
  run: (mode: string | null, options: { download: string | null; ignoreMemory: boolean }) => Promise<unknown>
}>()

const { t, locale } = useI18n()
const appSettings = useAppSettingsStore()
const { available, models, chosen, canPrompt, refresh } = useStemsModels()
const uid = useId()
const onMac = ref(false)
const visible = computed(() => available.value && (!!chosen.value?.ready || onMac.value))

const asking = ref(false)
/** Id of the model to download. */
const toGet = ref('')
/** What to do once the model is there; null when it is only to be fetched. */
let wanted: string | null = null

/** A separation that did not start for lack of memory. */
const short = ref<(StemsMemory & { mode: string }) | null>(null)
const shortText = computed(() => ({
  free: formatBytes(short.value?.free ?? 0, locale.value),
  needed: formatBytes(short.value?.needed ?? 0, locale.value),
}))

/** The settings are in another window and may have changed anything. */
function look() {
  return Promise.all([refresh(), appSettings.reloadStems()])
}

async function start(mode: string | null, options: { download: string | null; ignoreMemory: boolean }) {
  const error = await props.run(mode, options)
  const memory = error === undefined ? null : stemsMemoryShort(error)
  if (memory && mode) short.value = { ...memory, mode }
}

function ask(id: string, mode: string | null) {
  toGet.value = id
  wanted = mode
  asking.value = true
}

async function choose(mode: string) {
  await look()
  if (!chosen.value) return
  if (chosen.value.ready) await start(mode, { download: null, ignoreMemory: false })
  else ask(chosen.value.id, mode)
}

/** Another model for what comes next. */
async function pick(id: string) {
  await refresh()
  if (models.value.find((model) => model.id === id)?.ready) await appSettings.setStems('stemsModel', id)
  else ask(id, null)
}

function retry(ignoreMemory: boolean) {
  const mode = short.value?.mode
  short.value = null
  if (mode) void start(mode, { download: null, ignoreMemory })
}

function accept() {
  asking.value = false
  void start(wanted, { download: toGet.value, ignoreMemory: false })
}

async function decline() {
  asking.value = false
  await invoke('dismiss_stems_intent').catch(() => {})
  await refresh()
}

onMounted(async () => {
  try {
    onMac.value = platform() === 'macos'
  } catch {
    onMac.value = false
  }
  await look()
  if (canPrompt.value && chosen.value) ask(chosen.value.id, null)
})
</script>
