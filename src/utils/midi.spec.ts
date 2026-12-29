import { describe, expect, it } from 'vitest'
import {
  canBind, createPressDetector, noteName, parseMidiBindings, parseSoundMidi, sameTrigger, triggerOf,
  type MidiKind, type MidiMessage,
} from './midi'

const msg = (kind: MidiKind, number: number, value: number, channel = 1): MidiMessage => ({ kind, channel, number, value })

describe('stored MIDI bindings', () => {
  it('keeps what is valid and leaves out the rest', () => {
    const cc = { kind: 'cc', channel: 1, number: 7 }
    expect(parseMidiBindings({
      masterVolume: { ...cc, extra: 1 },
      stopAll: { kind: 'note', channel: 17, number: 1 },
      playPause: { kind: 'note', channel: 1, number: 128 },
      nextTab: { kind: 'sysex', channel: 1, number: 1 },
      prevTab: null,
      somethingElse: cc,
    })).toEqual({ masterVolume: cc })
    for (const raw of [null, undefined, 'x', 3, []]) expect(parseMidiBindings(raw)).toEqual({})
  })

  it('reads the rows of a project', () => {
    const row = { soundId: 'abc', kind: 'note', channel: 10, number: 36 }
    expect(parseSoundMidi([row, { ...row, soundId: '' }, { ...row, channel: '1' }, null, 'x'])).toEqual([row])
    expect(parseSoundMidi({ row })).toEqual([])
  })
})

describe('createPressDetector', () => {
  it('counts a key once, when it goes down', () => {
    const pressed = createPressDetector()
    expect([msg('note', 60, 90), msg('note', 60, 0), msg('note', 60, 1)].map(pressed)).toEqual([true, false, true])
    expect(pressed(msg('program', 3, 127))).toBe(true)
  })

  it('counts a knob once per way up, each knob for itself', () => {
    const pressed = createPressDetector()
    expect([10, 63, 64, 100, 127, 80, 20, 70].map((v) => pressed(msg('cc', 1, v))))
      .toEqual([false, false, true, false, false, false, false, true])
    expect(pressed(msg('cc', 2, 127))).toBe(true)
    expect(pressed(msg('cc', 1, 127, 2))).toBe(true)
  })
})

describe('binding', () => {
  it('takes only faders for the volume and no released key for anything', () => {
    expect(canBind(msg('cc', 7, 0), 'masterVolume')).toBe(true)
    expect(canBind(msg('pitch', 0, 3), 'masterVolume')).toBe(true)
    expect(canBind(msg('note', 60, 90), 'masterVolume')).toBe(false)
    expect(canBind(msg('note', 60, 90), 'sound')).toBe(true)
    expect(canBind(msg('note', 60, 0), 'sound')).toBe(false)
  })

  it('compares triggers without their value', () => {
    expect(sameTrigger(msg('cc', 7, 1), triggerOf(msg('cc', 7, 99)))).toBe(true)
    expect(sameTrigger(msg('cc', 7, 1), msg('cc', 7, 1, 2))).toBe(false)
    expect(sameTrigger(undefined, undefined)).toBe(false)
    expect(triggerOf(msg('cc', 7, 99))).toEqual({ kind: 'cc', channel: 1, number: 7 })
  })

  it('names notes', () => {
    expect([0, 60, 69, 127].map(noteName)).toEqual(['C-1', 'C4', 'A4', 'G9'])
  })
})
