import { describe, expect, it } from 'vitest'
import { foldText, matchesWords, queryWords } from './settingsSearch'

describe('settings search', () => {
  it('ignores case, accents and extra spaces', () => {
    expect(foldText('  Thème   SOMBRE ')).toBe('theme sombre')
    expect(foldText('Größe')).toBe('große')
  })

  it('needs every word, in any order', () => {
    const texts = ['Large player', 'Shows the player at the bottom in a larger size.']
    expect(matchesWords(queryWords('player large'), texts)).toBe(true)
    expect(matchesWords(queryWords('player waveform'), texts)).toBe(false)
  })

  it('matches everything for an empty query', () => {
    expect(queryWords('   ')).toEqual([])
    expect(matchesWords([], ['anything'])).toBe(true)
  })

  it('finds accented text with a plain query and the other way round', () => {
    expect(matchesWords(queryWords('apparence'), ['Apparence'])).toBe(true)
    expect(matchesWords(queryWords('lecture'), ['Lécture'])).toBe(true)
    expect(matchesWords(queryWords('oberflache'), ['Oberfläche'])).toBe(true)
  })
})
