import { describe, expect, it } from 'vitest'
import {
  createSoundErrorGate,
  formatLostSeconds,
  parseSoundError,
  soundErrorText,
  type SoundError,
} from './audioAlerts'

const t = (key: string, params?: Record<string, unknown>) =>
  params?.name ? `${key} [${String(params.name)}]` : key

const lost = (device: string, detail = ''): SoundError => ({ kind: 'deviceLost', device, detail })

describe('parseSoundError', () => {
  it('reads what the backend sends', () => {
    expect(parseSoundError({ kind: 'deviceLost', device: 'Speakers', detail: 'unplugged' }))
      .toEqual({ kind: 'deviceLost', device: 'Speakers', detail: 'unplugged' })
    expect(parseSoundError({ kind: 'deviceUnavailable', device: 'default' }))
      .toEqual({ kind: 'deviceUnavailable', device: 'default', detail: '' })
  })

  it('turns away anything else', () => {
    expect(parseSoundError(null)).toBeNull()
    expect(parseSoundError('deviceLost')).toBeNull()
    expect(parseSoundError({ kind: 'somethingNew', device: 'x' })).toBeNull()
  })
})

describe('soundErrorText', () => {
  it('names the device and appends what the backend said', () => {
    expect(soundErrorText(lost('Speakers', 'unplugged'), t))
      .toBe('audioAlert.outputLost [Speakers]\n\nunplugged')
    expect(soundErrorText({ kind: 'deviceUnavailable', device: 'USB DAC', detail: '' }, t))
      .toBe('audioAlert.outputUnavailable [USB DAC]')
  })

  it('does not present "default" as the name of a device', () => {
    expect(soundErrorText(lost('default'), t)).toBe('audioAlert.outputLostDefault [default]')
    expect(soundErrorText(lost(''), t)).toBe('audioAlert.outputLostDefault')
    expect(soundErrorText({ kind: 'deviceUnavailable', device: 'Default', detail: 'busy' }, t))
      .toBe('audioAlert.outputUnavailableDefault [Default]\n\nbusy')
  })
})

describe('createSoundErrorGate', () => {
  it('tells the same problem once until some time has passed', () => {
    let now = 1_000
    const tell = createSoundErrorGate(30_000, () => now)
    expect(tell(lost('Speakers'))).toBe(true)
    now += 5_000
    expect(tell(lost('Speakers'))).toBe(false)
    now += 30_000
    expect(tell(lost('Speakers'))).toBe(true)
  })

  it('tells another problem at once', () => {
    const now = 1_000
    const tell = createSoundErrorGate(30_000, () => now)
    expect(tell(lost('Speakers'))).toBe(true)
    expect(tell(lost('Headset'))).toBe(true)
    expect(tell({ kind: 'deviceUnavailable', device: 'Headset', detail: '' })).toBe(true)
    // And the first one again, now that something else came in between.
    expect(tell(lost('Speakers'))).toBe(true)
  })
})

describe('formatLostSeconds', () => {
  it('shows one decimal in the way of the language', () => {
    expect(formatLostSeconds(1.26, 'en')).toBe('1.3')
    expect(formatLostSeconds(1.26, 'de')).toBe('1,3')
    expect(formatLostSeconds(12, 'en')).toBe('12')
  })

  it('never shows a loss as nothing', () => {
    expect(formatLostSeconds(0.004, 'en')).toBe('0.1')
  })

  it('falls back when the language is unknown to the runtime', () => {
    expect(formatLostSeconds(2.5, 'not a locale')).toBe('2.5')
  })
})
