import { describe, expect, it, vi } from 'vitest'
import {
  createSaveGate,
  currentProjectOp,
  onProjectOp,
  projectOpsBusy,
  runProjectOp,
  whenProjectOpsIdle,
} from '~/utils/projectSession'

/** A promise settled from outside, to hold an operation open mid-way. */
function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

/** Lets every promise callback that is already due run. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('project operation queue', () => {
  it('runs operations one at a time, in the order they were asked for', async () => {
    const log: string[] = []
    const first = deferred()
    const a = runProjectOp('open', async () => {
      log.push('open starts')
      await first.promise
      log.push('open ends')
    })
    const b = runProjectOp('save', async () => { log.push('save') })
    const c = runProjectOp('discard', async () => { log.push('discard') })
    await settle()
    expect(log).toEqual(['open starts'])
    expect(currentProjectOp()).toBe('open')
    first.resolve()
    await Promise.all([a, b, c])
    expect(log).toEqual(['open starts', 'open ends', 'save', 'discard'])
    expect(currentProjectOp()).toBeNull()
  })

  it('hands back what the operation returned', async () => {
    await expect(runProjectOp('save', async () => 42)).resolves.toBe(42)
  })

  it('rejects a failed operation without holding up the ones behind it', async () => {
    const failed = runProjectOp('open', async () => { throw new Error('unreadable') })
    const next = runProjectOp('save', async () => 'saved')
    await expect(failed).rejects.toThrow('unreadable')
    await expect(next).resolves.toBe('saved')
    expect(projectOpsBusy()).toBe(false)
  })

  it('is busy while an operation runs or waits, and idle only after the last one', async () => {
    expect(projectOpsBusy()).toBe(false)
    const first = deferred()
    const second = deferred()
    void runProjectOp('save', () => first.promise)
    void runProjectOp('saveAs', () => second.promise)
    let idle = false
    void whenProjectOpsIdle().then(() => { idle = true })

    expect(projectOpsBusy()).toBe(true)
    first.resolve()
    await settle()
    // The second operation was queued before the wait began: it is waited for too.
    expect(projectOpsBusy()).toBe(true)
    expect(idle).toBe(false)
    second.resolve()
    await settle()
    expect(projectOpsBusy()).toBe(false)
    expect(idle).toBe(true)
  })

  it('tells listeners when an operation starts and ends, and survives one that throws', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const seen: (string | null)[] = []
    const stopBroken = onProjectOp(() => { throw new Error('listener bug') })
    const stop = onProjectOp((kind) => seen.push(kind))
    await runProjectOp('import', async () => {})
    await expect(runProjectOp('restore', async () => { throw new Error('no backup') })).rejects.toThrow('no backup')
    stop()
    stopBroken()
    await runProjectOp('save', async () => {})
    quiet.mockRestore()
    expect(seen).toEqual(['import', null, 'restore', null])
  })
})

describe('save gate', () => {
  type Options = { progress?: boolean; label: string }
  const merge = (a: Options, b: Options): Options => ({
    progress: !!(a.progress || b.progress),
    label: `${a.label}+${b.label}`,
  })

  it('starts a save right away when none is running', async () => {
    const save = vi.fn(async (_options: Options) => {})
    const gate = createSaveGate(save, merge)
    expect(gate.active()).toBe(false)
    const done = gate.request({ label: 'a' })
    expect(gate.active()).toBe(true)
    await done
    await settle()
    expect(gate.active()).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('folds every request made during a save into one follow-up', async () => {
    const running = deferred()
    const save = vi.fn<(options: Options) => Promise<void>>()
      .mockImplementationOnce(() => running.promise)
      .mockImplementation(async () => {})
    const gate = createSaveGate(save, merge)

    const first = gate.request({ label: 'a' })
    const followers = [
      gate.request({ label: 'b' }),
      gate.request({ label: 'c', progress: true }),
      gate.request({ label: 'd' }),
    ]
    expect(new Set(followers).size).toBe(1)
    expect(save).toHaveBeenCalledTimes(1)

    running.resolve()
    await Promise.all([first, ...followers])
    expect(save).toHaveBeenCalledTimes(2)
    // The follow-up starts after the changes of all three callers and has to
    // satisfy each of them.
    expect(save).toHaveBeenLastCalledWith({ label: 'b+c+d', progress: true })
  })

  it('runs the follow-up even when the save before it failed', async () => {
    const running = deferred()
    const save = vi.fn<(options: Options) => Promise<void>>()
      .mockImplementationOnce(() => running.promise)
      .mockImplementation(async () => {})
    const gate = createSaveGate(save, merge)

    const first = gate.request({ label: 'a' })
    const follower = gate.request({ label: 'b' })
    running.reject(new Error('disk full'))
    await expect(first).rejects.toThrow('disk full')
    await expect(follower).resolves.toBeUndefined()
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('gives every caller of a follow-up its outcome', async () => {
    const running = deferred()
    const save = vi.fn<(options: Options) => Promise<void>>()
      .mockImplementationOnce(() => running.promise)
      .mockImplementationOnce(async () => { throw new Error('locked') })
      .mockImplementation(async () => {})
    const gate = createSaveGate(save, merge)

    const first = gate.request({ label: 'a' })
    const b = gate.request({ label: 'b' })
    const c = gate.request({ label: 'c' })
    running.resolve()
    await first
    await expect(b).rejects.toThrow('locked')
    await expect(c).rejects.toThrow('locked')
    // The gate is free again afterwards.
    await settle()
    await gate.request({ label: 'd' })
    expect(save).toHaveBeenCalledTimes(3)
  })

  it('queues a second follow-up for requests made while the first follow-up runs', async () => {
    const one = deferred()
    const two = deferred()
    const save = vi.fn<(options: Options) => Promise<void>>()
      .mockImplementationOnce(() => one.promise)
      .mockImplementationOnce(() => two.promise)
      .mockImplementation(async () => {})
    const gate = createSaveGate(save, merge)

    const first = gate.request({ label: 'a' })
    const second = gate.request({ label: 'b' })
    one.resolve()
    await first
    await settle()
    expect(save).toHaveBeenCalledTimes(2)
    const third = gate.request({ label: 'c' })
    expect(third).not.toBe(second)
    two.resolve()
    await Promise.all([second, third])
    expect(save).toHaveBeenCalledTimes(3)
    expect(save).toHaveBeenLastCalledWith({ label: 'c' })
  })
})
