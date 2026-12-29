<!-- The MIDI sub-tab of the controls tab: device, app actions, sounds. -->
<template>
  <SettingsSection sub="midi" :title="$t('settings.midi.title')" heading="search">
    <SettingRow
      :label="$t('settings.midi.device')"
      :hint="deviceHint"
      layout="field"
    >
      <div class="settings-midi__device">
        <UISelect
          :model-value="appSettings.midiInput"
          :options="deviceOptions"
          @update:model-value="appSettings.setMidiInput($event)"
        />
        <button type="button" class="settings-btn settings-btn--nowrap" @click="refresh">
          {{ $t('settings.midi.refresh') }}
        </button>
      </div>
    </SettingRow>

    <p v-if="appSettings.midiInput" class="settings-midi__last" aria-live="off">
      <span class="settings-midi__lamp" :class="{ 'is-on': midiInput.connected }" />
      <span>{{ $t('settings.midi.last') }}</span>
      <strong>{{ midiInput.last ? `${describe(midiInput.last)} · ${midiInput.last.value}` : '–' }}</strong>
    </p>

    <h4 class="settings-section-divider">{{ $t('settings.midi.actions') }}</h4>
    <p class="settings-hint settings-hotkeys__hint">{{ $t('settings.midi.actionsHint') }}</p>
    <div v-for="action in MIDI_ACTIONS" :key="action" class="settings-midi__row">
      <span class="settings-label settings-midi__name">{{ $t(`settings.midi.action.${action}`) }}</span>
      <button
        type="button"
        class="settings-hotkeys__capture"
        :class="{ 'is-capturing': target === action }"
        :aria-pressed="target === action"
        :aria-label="`${$t(`settings.midi.action.${action}`)}: ${label(action, appSettings.midiBindings[action])}`"
        @click="toggleListening(action)"
      >{{ label(action, appSettings.midiBindings[action]) }}</button>
      <button
        type="button"
        class="settings-hotkeys__remove"
        :disabled="!appSettings.midiBindings[action]"
        :aria-label="`${$t('settings.hotkeys.remove')}: ${$t(`settings.midi.action.${action}`)}`"
        @click="appSettings.setMidiBinding(action, null)"
      >{{ $t('settings.hotkeys.remove') }}</button>
    </div>

    <h4 class="settings-section-divider">{{ $t('settings.midi.sounds') }}</h4>
    <p class="settings-hint settings-hotkeys__hint">{{ $t('settings.midi.soundsHint') }}</p>
    <div v-for="row in rows" :key="row.soundId" class="settings-midi__row">
      <span class="settings-label settings-midi__name" :class="{ 'is-missing': !names.has(row.soundId) }">
        {{ nameOf(row.soundId) }}
      </span>
      <button
        type="button"
        class="settings-hotkeys__capture"
        :class="{ 'is-capturing': target === soundTarget(row.soundId) }"
        :aria-pressed="target === soundTarget(row.soundId)"
        :aria-label="`${nameOf(row.soundId)}: ${label(soundTarget(row.soundId), row.trigger)}`"
        @click="toggleListening(soundTarget(row.soundId))"
      >{{ label(soundTarget(row.soundId), row.trigger) }}</button>
      <button
        type="button"
        class="settings-hotkeys__remove"
        :aria-label="`${$t('settings.hotkeys.remove')}: ${nameOf(row.soundId)}`"
        @click="removeSound(row.soundId)"
      >{{ $t('settings.hotkeys.remove') }}</button>
    </div>
    <div class="settings-midi__row">
      <UISelect
        model-value=""
        :options="soundOptions"
        :aria-label="$t('settings.midi.addSound')"
        searchable
        :search-label="$t('navbar.search')"
        :empty-text="$t('filter.none')"
        @update:model-value="addSound"
      />
    </div>

    <p v-if="note" class="settings-hint settings-hotkeys__conflict" role="status">{{ note }}</p>
  </SettingsSection>
</template>

<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { midiInput } from '~/composables/useMidi'
import {
  canBind, MIDI_ACTIONS, MIDI_FADER_ACTION, noteName, sameTrigger, triggerOf,
  type MidiAction, type MidiMessage, type MidiTrigger, type SoundMidi,
} from '~/utils/midi'

const { t } = useI18n()
const appStore = useAppStore()
const appSettings = useAppSettingsStore()
const projectStore = useProjectStore()

// ── Device ───────────────────────────────────────────────────────────────────
const inputs = ref<string[]>([])
const failed = ref(false)

async function refresh() {
  try {
    inputs.value = await invoke<string[]>('midi_inputs')
    failed.value = false
  } catch (e) {
    console.error('midi_inputs failed', e)
    inputs.value = []
    failed.value = true
  }
}

const deviceOptions = computed(() => {
  const picked = appSettings.midiInput
  const options = [{ value: '', label: t('settings.midi.off') }, ...inputs.value.map((name) => ({ value: name, label: name }))]
  // Unplugged is not the same as not wanted: it stays picked and in the list.
  if (picked && !inputs.value.includes(picked)) {
    options.push({ value: picked, label: t('settings.midi.missing', { name: picked }) })
  }
  return options
})

const deviceHint = computed(() => {
  if (!appSettings.midiInput) {
    if (failed.value) return t('settings.midi.unavailable')
    return inputs.value.length ? t('settings.midi.deviceHint') : t('settings.midi.noDevices')
  }
  return midiInput.connected ? t('settings.midi.connected') : t('settings.midi.waiting')
})

// ── Bindings ─────────────────────────────────────────────────────────────────
/** What the next message is bound to: an action, `sound:<id>`, or nothing. */
const target = ref<string | null>(null)
const note = ref('')
const soundTarget = (soundId: string) => `sound:${soundId}`

const bound = computed<SoundMidi[]>(() => projectStore.configFile.settings.soundMidi ?? [])
const names = computed(() => new Map(projectStore.configFile.files.map((f) => [f.id, f.name])))
const nameOf = (soundId: string) => names.value.get(soundId) || t('settings.hotkeys.unknownId')

/** The bound sounds, and the one that is about to be. */
const rows = computed(() => {
  const out: { soundId: string, trigger?: MidiTrigger }[] = bound.value.map((row) => ({ soundId: row.soundId, trigger: row }))
  const pending = target.value?.startsWith('sound:') ? target.value.slice(6) : ''
  if (pending && !out.some((row) => row.soundId === pending)) out.push({ soundId: pending })
  return out
})

const soundOptions = computed(() => {
  const taken = new Set(rows.value.map((row) => row.soundId))
  return [
    { value: '', label: t('settings.midi.addSound') },
    ...projectStore.configFile.files
      .filter((f) => f.id && !taken.has(f.id))
      .map((f) => ({ value: f.id!, label: f.name }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ]
})

function describe(trigger: MidiTrigger): string {
  const { channel, number } = trigger
  if (trigger.kind === 'note') return t('settings.midi.eventNote', { channel, note: noteName(number), number })
  if (trigger.kind === 'cc') return t('settings.midi.eventCc', { channel, number })
  if (trigger.kind === 'program') return t('settings.midi.eventProgram', { channel, number })
  return t('settings.midi.eventPitch', { channel })
}

function label(of: string, trigger: MidiTrigger | undefined): string {
  if (target.value === of) return of === MIDI_FADER_ACTION ? t('settings.midi.moveFader') : t('settings.midi.listening')
  return trigger ? describe(trigger) : t('settings.hotkeys.unset')
}

function toggleListening(next: string) {
  note.value = ''
  target.value = target.value === next ? null : next
}

function writeSounds(next: SoundMidi[]) {
  projectStore.setSetting('soundMidi', next)
}

function addSound(soundId: string) {
  if (soundId) toggleListening(soundTarget(soundId))
}

function removeSound(soundId: string) {
  if (target.value === soundTarget(soundId)) target.value = null
  writeSounds(bound.value.filter((row) => row.soundId !== soundId))
}

/** One message does one thing: whatever had it before loses it, and that is said. */
function bind(message: MidiMessage) {
  const at = target.value
  if (!at) return
  const action = MIDI_ACTIONS.find((a) => a === at)
  if (!canBind(message, action ?? 'sound')) return
  const trigger = triggerOf(message)
  const lost: string[] = []
  for (const other of MIDI_ACTIONS) {
    if (other !== at && sameTrigger(appSettings.midiBindings[other], trigger)) {
      lost.push(t(`settings.midi.action.${other}`))
      appSettings.setMidiBinding(other, null)
    }
  }
  const soundId = action ? '' : at.slice(6)
  const kept = bound.value.filter((row) => {
    if (row.soundId === soundId) return false
    if (!sameTrigger(row, trigger)) return true
    lost.push(nameOf(row.soundId))
    return false
  })
  if (soundId) kept.push({ soundId, ...trigger })
  if (soundId || kept.length !== bound.value.length) writeSounds(kept)
  if (action) appSettings.setMidiBinding(action as MidiAction, trigger)
  target.value = null
  note.value = lost.length ? t('settings.midi.taken', { name: lost.join(', ') }) : ''
}

watch(target, (at) => { midiInput.capture = at ? bind : null })

/** A sound sent here by its right-click menu: listen for it at once. */
function consumePending() {
  const id = appStore.pendingMidiSoundId
  if (!id) return
  appStore.pendingMidiSoundId = null
  target.value = soundTarget(id)
  note.value = appSettings.midiInput ? '' : t('settings.midi.pickDevice')
}

function onEscape(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !target.value) return
  target.value = null
  e.preventDefault()
  e.stopPropagation()
}

watch(() => appStore.pendingMidiSoundId, consumePending)
watch(() => appStore.activeOverlay, (overlay) => {
  if (overlay === 'settings') void refresh()
  else target.value = null
})
watch(() => midiInput.connected, () => { void refresh() })
onMounted(() => {
  window.addEventListener('keydown', onEscape, true)
  void refresh()
  consumePending()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onEscape, true)
  midiInput.capture = null
})
</script>
