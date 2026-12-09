import { describe, expect, it } from 'vitest'
import { hasHostIn } from './runtime'

describe('hasHostIn', () => {
  it('finds the desktop app by its bridge', () => {
    expect(hasHostIn({ __TAURI_INTERNALS__: {} })).toBe(true)
  })

  it('finds the desktop behind the web UI', () => {
    expect(hasHostIn({ __SN_REMOTE__: true })).toBe(true)
  })

  it('finds nothing in an ordinary browser', () => {
    expect(hasHostIn({})).toBe(false)
    expect(hasHostIn({ __SN_REMOTE__: false })).toBe(false)
  })
})
