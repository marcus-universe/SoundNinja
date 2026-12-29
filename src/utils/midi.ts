/**
 * MIDI input: what a controller sends, what the app can do with it, and how
 * a message finds the action it is bound to.
 *
 * The backend (`midi.rs`) owns the device and passes its messages on. The
 * bindings of the app actions belong to this computer and are app settings;
 * those of sounds belong to the board and are stored in the project.
 */

/** `cc` is a control change, `pitch` the pitch bend wheel, which some faders send. */
export type MidiKind = 'note' | 'cc' | 'program' | 'pitch'

/** What a binding is recognised by. */
export interface MidiTrigger {
  kind: MidiKind
  /** 1–16. */
  channel: number
  /** Note, controller or program; 0 for `pitch`. */
  number: number
}

/** One message of the backend's `midi_message` event. */
export interface MidiMessage extends MidiTrigger {
  /** 0–127. A released key is a `note` with 0. */
  value: number
}

/** One row of the project setting `soundMidi`. `soundId` is `SoundFile.id`. */
export interface SoundMidi extends MidiTrigger {
  soundId: string
}

/** What a controller can do besides playing sounds, in the order of the settings page. */
export const MIDI_ACTIONS = [
  'playPause',
  'stopAll',
  'loopToggle',
  'masterVolume',
  'volumeUp',
  'volumeDown',
  'nextTab',
  'prevTab',
] as const
export type MidiAction = (typeof MIDI_ACTIONS)[number]

/** The action that follows a fader or knob; all others are pressed. */
export const MIDI_FADER_ACTION = 'masterVolume' satisfies MidiAction

export type MidiBindings = Partial<Record<MidiAction, MidiTrigger>>

const KINDS: readonly string[] = ['note', 'cc', 'program', 'pitch'] satisfies MidiKind[]

function inRange(value: unknown, from: number, to: number): value is number {
  return Number.isInteger(value) && (value as number) >= from && (value as number) <= to
}

/** The trigger in a stored value, or null when it is none. */
function readTrigger(raw: unknown): MidiTrigger | null {
  if (!raw || typeof raw !== 'object') return null
  const { kind, channel, number } = raw as Record<string, unknown>
  if (typeof kind !== 'string' || !KINDS.includes(kind)) return null
  if (!inRange(channel, 1, 16) || !inRange(number, 0, 127)) return null
  return { kind: kind as MidiKind, channel, number }
}

/** Reads the stored app setting `midiBindings`. What is not understood is left out. */
export function parseMidiBindings(raw: unknown): MidiBindings {
  const out: MidiBindings = {}
  if (!raw || typeof raw !== 'object') return out
  for (const action of MIDI_ACTIONS) {
    const trigger = readTrigger((raw as Record<string, unknown>)[action])
    if (trigger) out[action] = trigger
  }
  return out
}

/** Reads the stored project setting `soundMidi`. What is not understood is left out. */
export function parseSoundMidi(raw: unknown): SoundMidi[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((row) => {
    const trigger = readTrigger(row)
    const soundId = (row as { soundId?: unknown } | null)?.soundId
    return trigger && typeof soundId === 'string' && soundId ? [{ soundId, ...trigger }] : []
  })
}

export function sameTrigger(a: MidiTrigger | undefined, b: MidiTrigger | undefined): boolean {
  return !!a && !!b && a.kind === b.kind && a.channel === b.channel && a.number === b.number
}

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']

/** `60` as `C4`. Some makers call the same key C3, so the number is shown along with it. */
export function noteName(number: number): string {
  return `${NOTES[number % 12]}${Math.floor(number / 12) - 1}`
}

/**
 * Tells presses from the rest of what a controller sends. A key counts when
 * it goes down, not when it comes up. A knob or a button that sends control
 * changes counts when it passes the middle upwards, once, not with every
 * step it takes above that.
 */
export function createPressDetector() {
  const last = new Map<string, number>()
  return (message: MidiMessage): boolean => {
    if (message.kind === 'note' || message.kind === 'program') return message.value > 0
    const key = `${message.kind}:${message.channel}:${message.number}`
    const before = last.get(key) ?? 0
    last.set(key, message.value)
    return message.value >= 64 && before < 64
  }
}

/** Whether a message can be bound to `target` while the settings are listening. */
export function canBind(message: MidiMessage, target: MidiAction | 'sound'): boolean {
  // A volume that follows a key would jump between silent and full.
  if (target === MIDI_FADER_ACTION) return message.kind === 'cc' || message.kind === 'pitch'
  return message.value > 0
}

/** The bare trigger of a message, to be stored. */
export function triggerOf({ kind, channel, number }: MidiTrigger): MidiTrigger {
  return { kind, channel, number }
}
