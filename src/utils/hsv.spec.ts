import { describe, expect, it } from 'vitest'
import { hexToHsv, hsvToHex, normalizeHex } from './hsv'

describe('normalizeHex', () => {
  it('takes the forms people type and returns #rrggbb in lower case', () => {
    expect(normalizeHex('0af')).toBe('#00aaff')
    expect(normalizeHex(' #00AAFF ')).toBe('#00aaff')
    expect(normalizeHex('#00aaff80')).toBe('#00aaff')
  })

  it('rejects anything that is not a hex colour', () => {
    expect(normalizeHex('blue')).toBeNull()
    expect(normalizeHex('#12345')).toBeNull()
    expect(normalizeHex('')).toBeNull()
  })
})

describe('hexToHsv and hsvToHex', () => {
  it('know the primaries, black, white and grey', () => {
    expect(hexToHsv('#ff0000')).toEqual({ h: 0, s: 1, v: 1 })
    expect(hexToHsv('#00ff00')).toEqual({ h: 120, s: 1, v: 1 })
    expect(hexToHsv('#0000ff')).toEqual({ h: 240, s: 1, v: 1 })
    expect(hexToHsv('#000000')).toEqual({ h: 0, s: 0, v: 0 })
    expect(hexToHsv('#ffffff')).toEqual({ h: 0, s: 0, v: 1 })
    expect(hsvToHex({ h: 0, s: 0, v: 0.5 })).toBe('#808080')
  })

  it('come back to the same colour', () => {
    for (const hex of ['#00d4ff', '#222831', '#c0392b', '#f5f5f5', '#7f3fbf']) {
      const hsv = hexToHsv(hex)!
      expect(hsvToHex(hsv)).toBe(hex)
    }
  })

  it('wrap the hue and clamp saturation and value', () => {
    expect(hsvToHex({ h: 360, s: 1, v: 1 })).toBe('#ff0000')
    expect(hsvToHex({ h: -120, s: 2, v: 1 })).toBe('#0000ff')
    expect(hsvToHex({ h: 0, s: 0, v: -1 })).toBe('#000000')
  })

  it('has no HSV for what is not a hex colour', () => {
    expect(hexToHsv('red')).toBeNull()
  })
})
