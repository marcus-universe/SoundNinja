import { describe, expect, it } from 'vitest'
import { errorText } from './errorText'

describe('errorText', () => {
  it('uses the fallback when nothing was thrown along', () => {
    expect(errorText(null, 'Unknown error')).toBe('Unknown error')
    expect(errorText(undefined, 'Unknown error')).toBe('Unknown error')
  })

  it('shows a string as it is, as Tauri commands reject', () => {
    expect(errorText('file is locked', 'x')).toBe('file is locked')
    expect(errorText('', 'x')).toBe('')
  })

  it('shows the message of an Error, and its name when it has none', () => {
    expect(errorText(new Error('disk full'), 'x')).toBe('disk full')
    expect(errorText(new TypeError(''), 'x')).toBe('TypeError')
  })

  it('shows an object as JSON', () => {
    expect(errorText({ code: 5, message: 'busy' }, 'x')).toBe('{"code":5,"message":"busy"}')
  })

  it('still answers for what JSON cannot write', () => {
    const loop: Record<string, unknown> = {}
    loop.self = loop
    expect(errorText(loop, 'x')).toBe('[object Object]')
  })
})
