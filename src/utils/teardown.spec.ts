import { describe, expect, it, vi } from 'vitest'
import { createTeardown } from './teardown'

describe('createTeardown', () => {
  it('releases everything it holds when it runs', () => {
    const teardown = createTeardown()
    const first = vi.fn()
    const second = vi.fn()
    teardown.add(first)
    teardown.add(second)
    teardown.run()
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
    expect(teardown.size).toBe(0)
  })

  it('lets go of an entry its owner released', () => {
    const teardown = createTeardown()
    const release = vi.fn()
    const once = teardown.add(release)
    expect(teardown.size).toBe(1)
    once()
    expect(teardown.size).toBe(0)
    teardown.run()
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('does not grow with handles that come and go', () => {
    const teardown = createTeardown()
    for (let i = 0; i < 50; i++) teardown.add(() => {})()
    expect(teardown.size).toBe(0)
  })

  it('releases a late arrival at once', () => {
    const teardown = createTeardown()
    teardown.run()
    const late = vi.fn()
    teardown.add(late)
    expect(late).toHaveBeenCalledTimes(1)
    expect(teardown.size).toBe(0)
  })

  it('goes on when one release throws', () => {
    const teardown = createTeardown()
    const after = vi.fn()
    teardown.add(() => { throw new Error('window gone') })
    teardown.add(after)
    expect(() => teardown.run()).not.toThrow()
    expect(after).toHaveBeenCalledTimes(1)
  })

  it('runs a second time without releasing twice', () => {
    const teardown = createTeardown()
    const release = vi.fn()
    teardown.add(release)
    teardown.run()
    teardown.run()
    expect(release).toHaveBeenCalledTimes(1)
  })
})
