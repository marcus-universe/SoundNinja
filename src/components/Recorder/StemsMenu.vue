<!--
  Separates voice and music. Asks before the model is downloaded and when too
  little memory is free. Without the engine, or before the model is there,
  nothing is shown; macOS has no installer that fetches it, so there the
  button stays and offers the download.
-->
<template>
  <!-- Nothing is given back to the menu: it would stay open until the work is done. -->
  <Menu v-if="visible" @action="(mode) => { choose(mode) }">
    <MenuTrigger class="rec-btn rec-stems" :disabled="disabled">
      <Icons icon="stems" />
      {{ $t('recordEditor.stems') }}
    </MenuTrigger>
    <MenuContent>
      <MenuItem value="vocals">{{ $t('recordEditor.stemsVocals') }}</MenuItem>
      <MenuItem value="music">{{ $t('recordEditor.stemsMusic') }}</MenuItem>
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
    <p class="settings-hint">
      <strong>{{ status?.modelLabel || 'BS-RoFormer' }}</strong>
      – {{ $t('recordEditor.stemsModelDesc') }} ({{ status?.modelSizeHint || '~158 MB' }})
    </p>
    <p class="settings-hint">{{ $t('recordEditor.stemsThirdParty') }}</p>
    <p class="settings-hint">
      <a class="rec-link" href="#" @click.prevent="openModelPage">{{ modelPage }}</a>
    </p>
    <p v-if="!status?.available" class="rec-warning">{{ $t('recordEditor.stemsEngineMissing') }}</p>
    <div class="rec-answers">
      <button v-if="status?.available" class="settings-btn settings-btn--primary" type="button" autofocus @click="accept">
        {{ $t('recordEditor.stemsYes') }}
      </button>
      <button v-else class="settings-btn" type="button" @click="openModelPage">{{ $t('recordEditor.stemsOpenModel') }}</button>
      <button class="settings-btn" type="button" @click="decline">
        {{ status?.available ? $t('recordEditor.stemsNo') : $t('recordEditor.cancel') }}
      </button>
    </div>
  </DialogField>
</template>

<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { platform } from '@tauri-apps/plugin-os'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/vue/menu'
import { formatBytes } from '~/utils/formatBytes'
import { openInSystemBrowser } from '~/utils/openExternal'
import { stemsMemoryShort, type StemsMemory } from '~/utils/stemsStatus'

interface StemsStatus {
  available: boolean
  modelReady: boolean
  /** The installer was told to fetch the model; ask about it once. */
  canPrompt: boolean
  modelLabel: string
  modelPageUrl: string
  modelSizeHint: string
}

const props = defineProps<{
  disabled: boolean
  /**
   * Does the work with the editor locked: the download first when it is
   * wanted, then the separation unless `mode` is null. Gives back what it
   * failed with.
   */
  run: (mode: string | null, options: { download: boolean; ignoreMemory: boolean }) => Promise<unknown>
}>()

const { locale } = useI18n()
const status = ref<StemsStatus | null>(null)
const onMac = ref(false)
const visible = computed(() => !!status.value?.available && (status.value.modelReady || onMac.value))
const modelPage = computed(() => status.value?.modelPageUrl || 'https://huggingface.co/xycld/BS-RoFormer-ONNX')

const asking = ref(false)
/** What to do once the model is there; null when it is only to be fetched. */
let wanted: string | null = null

/** A separation that did not start for lack of memory. */
const short = ref<(StemsMemory & { mode: string }) | null>(null)
const shortText = computed(() => ({
  free: formatBytes(short.value?.free ?? 0, locale.value),
  needed: formatBytes(short.value?.needed ?? 0, locale.value),
}))

async function readStatus() {
  // Without an answer there is no stem separation, and the button stays away.
  status.value = await invoke<StemsStatus | null>('get_stems_status').catch(() => null)
}

async function start(mode: string | null, options = { download: false, ignoreMemory: false }) {
  const error = await props.run(mode, options)
  const memory = error === undefined ? null : stemsMemoryShort(error)
  if (memory && mode) short.value = { ...memory, mode }
  if (options.download) await readStatus()
}

async function choose(mode: string) {
  await readStatus()
  if (status.value?.available && status.value.modelReady) return start(mode)
  wanted = mode
  asking.value = true
}

function retry(ignoreMemory: boolean) {
  const mode = short.value?.mode
  short.value = null
  if (mode) void start(mode, { download: false, ignoreMemory })
}

function accept() {
  asking.value = false
  void start(wanted, { download: true, ignoreMemory: false })
}

async function decline() {
  asking.value = false
  await invoke('dismiss_stems_intent').catch(() => {})
  await readStatus()
}

function openModelPage() {
  void openInSystemBrowser(modelPage.value)
}

onMounted(async () => {
  try {
    onMac.value = platform() === 'macos'
  } catch {
    onMac.value = false
  }
  await readStatus()
  if (status.value?.canPrompt) {
    wanted = null
    asking.value = true
  }
})
</script>
