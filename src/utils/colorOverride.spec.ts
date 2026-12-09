import { describe, expect, it } from 'vitest'
import { parseOverride, serializeOverride } from './colorOverride'

describe('parseOverride', () => {
  it('reads the colors a sound or tab was given', () => {
    expect(parseOverride('{"bg":"#112233","text":"#fff","border":"#11223344"}')).toEqual({
      bg: '#112233',
      text: '#fff',
      border: '#11223344',
    })
  })

  it('reads a bare hex string of an older project as the border color', () => {
    expect(parseOverride('#00d4ff')).toEqual({ border: '#00d4ff' })
  })

  it('drops what CSS would not read as a color', () => {
    // Five and seven digits are no color; a button would lose its color.
    expect(parseOverride('{"bg":"#12345","text":"#1234567","border":"red","bgHover":"#abcd"}')).toEqual({
      bgHover: '#abcd',
    })
    expect(parseOverride('#12345')).toEqual({})
  })

  it('gives no override for nothing, for an empty object and for broken JSON', () => {
    expect(parseOverride('')).toEqual({})
    expect(parseOverride(null)).toEqual({})
    expect(parseOverride('{}')).toEqual({})
    expect(parseOverride('{"bg":')).toEqual({})
    expect(parseOverride('[1]')).toEqual({})
  })

  it('comes back the same after being stored', () => {
    const colors = { bg: '#112233', borderHover: '#abc' }
    expect(parseOverride(serializeOverride(colors))).toEqual(colors)
  })
})
