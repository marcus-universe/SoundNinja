/**
 * Lets a MIDI controller play sounds and work the player. Runs in the main
 * window; the bindings are made in the settings (`SettingsMidi`).
 */
import { invoke } from '@tauri-apps/api/core'
import { reactive, watch } from 'vue'
import { useAppStore } from '~/stores/app'
import { useAppSettingsStore } from '~/stores/appSettings'
import { useProjectStore } from '~/stores/project'
import { requestPlay, requestStopAll } from '~/utils/boardCommands'
import {
  createPressDetector, MIDI_ACTIONS, MIDI_FADER_ACTION, sameTrigger,
  type MidiAction, type MidiMessage,
} from '~/utils/midi'
import { toggleLoop, togglePlayPause } from '~/utils/playerActions'
import type { Listen } from '~/utils/tauriEvents'
import type { Teardown } from '~/utils/teardown'

/** A volume that follows a fader is written to the settings once the fader rests. */
const SAVE_VOLUME_MS = 600
const VOLUME_STEP = 0.05

/** What the settings page shows, and its way to take messages for itself. */
export const midiInput = reactive({
  connected: false,
  last: null as MidiMessage | null,
  /** While set, messages go here and trigger nothing: a binding is being made. */
  capture: null as ((message: MidiMessage) => void) | null,
})

/** Call during setup; `start` opens the device. */
export function useMidi() {
  const appStore = useAppStore()
  const appSettings = useAppSettingsStore()
  const projectStore = useProjectStore()

  const pressed = createPressDetector()
  let saveVolume: ReturnType<typeof setTimeout> | undefined
  let lastPlayed = ''

  function setVolume(volume: number): void {
    void appSettings.applyOutputVolumeLive(volume)
    clearTimeout(saveVolume)
    saveVolume = setTimeout(() => { void appSettings.setOutputVolume(appSettings.outputVolume) }, SAVE_VOLUME_MS)
  }

  async function run(action: Exclude<MidiAction, typeof MIDI_FADER_ACTION>): Promise<void> {
    switch (action) {
      case 'playPause':
        // With nothing to pause it is a play button.
        if (!(await togglePlayPause())) requestPlay(lastPlayed)
        break
      case 'stopAll':
        requestStopAll()
        break
      case 'loopToggle':
        await toggleLoop()
        break
      case 'volumeUp':
        setVolume(appSettings.outputVolume + VOLUME_STEP)
        break
      case 'volumeDown':
        setVolume(appSettings.outputVolume - VOLUME_STEP)
        break
      case 'nextTab':
        appStore.stepTab(1)
        break
      case 'prevTab':
        appStore.stepTab(-1)
        break
      default: {
        // Fails to compile when MIDI_ACTIONS gains an action that is not
        // handled above.
        const unhandled: never = action
        void unhandled
      }
    }
  }

  function onMessage(message: MidiMessage): void {
    midiInput.last = message
    // Asked for every message, so that it knows where each knob stands.
    const isPress = pressed(message)
    if (midiInput.capture) {
      midiInput.capture(message)
      return
    }
    const bound = appSettings.midiBindings
    if (sameTrigger(bound[MIDI_FADER_ACTION], message)) {
      setVolume(message.value / 127)
      return
    }
    if (!isPress) return
    for (const action of MIDI_ACTIONS) {
      if (action !== MIDI_FADER_ACTION && sameTrigger(bound[action], message)) {
        run(action).catch((e) => console.error(`MIDI action ${action} failed`, e))
        return
      }
    }
    const sound = (projectStore.configFile.settings.soundMidi ?? []).find((row) => sameTrigger(row, message))
    if (sound) requestPlay(sound.soundId)
  }

  async function open(name: string): Promise<void> {
    midiInput.connected = false
    midiInput.last = null
    try {
      midiInput.connected = await invoke<boolean>('midi_open', { name: name || null })
    } catch (e) {
      console.error('midi_open failed', e)
    }
  }

  /** Opens the device of the settings and follows them from then on. */
  async function start(teardown: Teardown, listen: Listen): Promise<void> {
    void listen<MidiMessage>('midi_message', (e) => onMessage(e.payload))
    void listen<{ connected: boolean }>('midi_device', (e) => { midiInput.connected = !!e.payload?.connected })
    teardown.add(() => clearTimeout(saveVolume))
    teardown.add(watch(
      () => (projectStore.configFile.files ?? []).find((f) => f.active)?.id,
      (id) => { if (id) lastPlayed = id },
    ))
    teardown.add(watch(() => appSettings.midiInput, (name) => { void open(name) }))
    if (appSettings.midiInput) await open(appSettings.midiInput)
  }

  return { start }
}
