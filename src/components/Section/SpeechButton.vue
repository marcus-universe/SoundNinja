<template>
  <span v-if="available" class="speech">
    <span class="speech__status" role="status">{{ statusText }}</span>
    <button
      type="button"
      class="searchBar__btn speech__btn"
      :class="{ 'is-listening': phase === 'listening', 'is-thinking': phase === 'thinking' }"
      :style="{ '--speech-level': level }"
      :aria-label="buttonText"
      :title="buttonText"
      @mousedown.prevent
      @click="onClick"
    >
      <Icons icon="mic" custom-class="searchBar__icon" />
    </button>
  </span>
</template>

<script setup lang="ts">
/**
 * Speaks a search instead of typing it. The backend records until the speaker
 * pauses and turns it into text on this machine (`src-tauri/src/speech/`).
 * It never holds anything up: a second press, Escape or typing gives it up
 * at once, whatever the backend is doing. A click leaves the focus in the
 * search field, so that typing works right away.
 *
 * Without the model a press leads to the settings, where it is downloaded.
 * Not there at all in builds without the engine and in the web UI, whose
 * browser is not where the microphone of the backend is.
 */
import { invoke } from '@tauri-apps/api/core'
import { spokenName } from '~/utils/boardFilter'
import { isRemote } from '~/utils/runtime'
import { createListen } from '~/utils/tauriEvents'
import { createTeardown } from '~/utils/teardown'

const emit = defineEmits<{ text: [text: string] }>()

const appStore = useAppStore()
const appSettings = useAppSettingsStore()
const projectStore = useProjectStore()
const { t, locale } = useI18n()

type Phase = 'idle' | 'listening' | 'thinking' | 'nothing'
const phase = ref<Phase>('idle')
const { available, chosen, refresh } = useSpeechModels()
const level = ref(0)
let nothingTimer: ReturnType<typeof setTimeout> | undefined

const statusText = computed(() => {
  if (phase.value === 'listening') return t('speech.listening')
  if (phase.value === 'thinking') return t('speech.thinking')
  return phase.value === 'nothing' ? t('speech.nothing') : ''
})

const buttonText = computed(() => {
  if (phase.value === 'listening') return t('speech.stop')
  return phase.value === 'thinking' ? t('speech.cancel') : t('speech.start')
})

/** Counts the searches: an answer to one that was given up is not for us. */
let current = 0

const teardown = createTeardown()
const listen = createListen(teardown)

onMounted(async () => {
  if (isRemote) return
  void listen('speech_thinking', () => {
    if (phase.value === 'listening') phase.value = 'thinking'
  })
  void listen<number>('record_level', (e) => {
    if (phase.value === 'listening') level.value = Number(e.payload) || 0
  })
  try {
    await refresh()
  } catch (e) {
    console.error('get_speech_status failed', e)
  }
})
onBeforeUnmount(() => {
  cancel()
  clearTimeout(nothingTimer)
  teardown.run()
})

async function onClick() {
  if (phase.value === 'thinking') {
    cancel()
    return
  }
  if (phase.value === 'listening') {
    // Done speaking: use what there is, without waiting for the pause.
    void invoke('speech_stop', { cancel: false })
    return
  }
  clearTimeout(nothingTimer)
  const mine = ++current
  phase.value = 'idle'
  try {
    if (!appSettings.loaded) await appSettings.load()
    await refresh()
    if (mine !== current) return
    const model = chosen.value
    if (!model?.ready) {
      appStore.openSettingsTab('speech')
      return
    }
    phase.value = 'listening'
    level.value = 0
    const names = (projectStore.configFile.files ?? []).map((f) => f.name ?? '')
    // The capture of what the computer plays hears no microphone.
    const loopback = appSettings.inputLoopback
    const text = await invoke<string>('speech_listen', {
      deviceName: (!loopback && appSettings.inputSource) || 'default',
      hostName: appSettings.inputHost || null,
      model: model.id,
      language: locale.value,
      hints: [...(projectStore.configFile.tags ?? []).map((tag) => tag.name), ...names],
    })
    if (mine !== current) return
    phase.value = 'idle'
    if (text) {
      emit('text', spokenName(text, names))
    } else {
      phase.value = 'nothing'
      nothingTimer = setTimeout(() => { if (phase.value === 'nothing') phase.value = 'idle' }, 4000)
    }
  } catch (e) {
    if (mine !== current) return
    phase.value = 'idle'
    appStore.setErrorActive(t('speech.failed', { error: String(e) }))
  }
}

/** Throws away what was said. False when nothing was going on. */
function cancel(): boolean {
  if (phase.value !== 'listening' && phase.value !== 'thinking') return false
  current++
  phase.value = 'idle'
  void invoke('speech_stop', { cancel: true })
  return true
}

defineExpose({ cancel })
</script>
