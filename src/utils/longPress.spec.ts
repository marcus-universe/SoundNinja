import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('~/utils/runtime', () => ({ isRemote: false }))

const { useLongPress } = await import('./longPress')

function press(pointerType: string, x = 10, y = 10, button = 0): PointerEvent {
  return { pointerType, clientX: x, clientY: y, button } as PointerEvent
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', globalThis)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useLongPress', () => {
  it('fires for a finger held still, and eats the click after it', () => {
    const lp = useLongPress()
    const fire = vi.fn()
    lp.start(press('touch', 40, 50), fire)
    vi.advanceTimersByTime(500)
    expect(fire).toHaveBeenCalledWith(40, 50)
    const click = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as Event
    expect(lp.eaten(click)).toBe(true)
    expect(lp.eaten(click)).toBe(false)
  })

  it('fires for a pen on the desktop', () => {
    const lp = useLongPress()
    const fire = vi.fn()
    lp.start(press('pen'), fire)
    vi.advanceTimersByTime(500)
    expect(fire).toHaveBeenCalledOnce()
  })

  it('leaves the mouse alone on the desktop', () => {
    const lp = useLongPress()
    const fire = vi.fn()
    lp.start(press('mouse'), fire)
    vi.advanceTimersByTime(1000)
    expect(fire).not.toHaveBeenCalled()
  })

  it('does not fire when the finger moves or lifts early', () => {
    const lp = useLongPress()
    const fire = vi.fn()
    lp.start(press('touch', 0, 0), fire)
    lp.move(press('touch', 20, 0))
    vi.advanceTimersByTime(1000)
    lp.start(press('touch', 0, 0), fire)
    vi.advanceTimersByTime(200)
    lp.end()
    vi.advanceTimersByTime(1000)
    expect(fire).not.toHaveBeenCalled()
    expect(lp.eaten()).toBe(false)
  })
})
