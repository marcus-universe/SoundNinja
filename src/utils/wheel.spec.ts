import { describe, expect, it } from 'vitest'
import { wheelToTabScroll } from './wheel'

describe('wheelToTabScroll', () => {
  it('turns a mouse wheel notch into a smooth step sideways', () => {
    expect(wheelToTabScroll({ deltaX: 0, deltaY: 100, deltaMode: 0 })).toEqual({ left: 100, smooth: true })
    expect(wheelToTabScroll({ deltaX: 0, deltaY: -3, deltaMode: 1 })).toEqual({ left: -120, smooth: true })
  })

  it('leaves sideways trackpad movement to the browser', () => {
    expect(wheelToTabScroll({ deltaX: 12.5, deltaY: 1, deltaMode: 0 })).toBeNull()
    expect(wheelToTabScroll({ deltaX: -4, deltaY: 4, deltaMode: 0 })).toBeNull()
  })

  it('follows up-and-down trackpad movement pixel for pixel', () => {
    expect(wheelToTabScroll({ deltaX: 0.5, deltaY: 6.25, deltaMode: 0 })).toEqual({ left: 6.25, smooth: false })
  })

  it('scrolls a page as a fixed step', () => {
    expect(wheelToTabScroll({ deltaX: 0, deltaY: -1, deltaMode: 2 })).toEqual({ left: -300, smooth: true })
  })
})
