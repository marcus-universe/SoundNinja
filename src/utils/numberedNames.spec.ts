import { describe, expect, it } from 'vitest'
import { numberedNames, withoutNumber } from './numberedNames'

describe('numberedNames', () => {
  it('counts up from one', () => {
    expect(numberedNames(' Drum ', 3)).toEqual(['Drum 1', 'Drum 2', 'Drum 3'])
    expect(numberedNames('Drum', 0)).toEqual([])
  })
})

describe('withoutNumber', () => {
  it('takes a number off the end, and only there', () => {
    expect(withoutNumber('Drum 12')).toBe('Drum')
    expect(withoutNumber('808 Kick')).toBe('808 Kick')
    expect(withoutNumber('Take5')).toBe('Take5')
    expect(withoutNumber('42')).toBe('42')
  })
})
