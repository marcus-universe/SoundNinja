/**
 * Collects what a component has to give back when it goes away and that Vue
 * does not track by itself: handles of Tauri events, watchers started after
 * an `await`, listeners on `window`.
 *
 * Each entry is released once, by whoever comes first: the code that asked
 * for it, or the unmount. An entry that arrives after the unmount (an event
 * handle still on its way from the backend) is released at once instead of
 * staying behind.
 */
export interface Teardown {
  /** Takes a release function and gives back one that runs it only once. */
  add(release: () => void): () => void
  /** Releases everything still held, and everything added from now on. */
  run(): void
  /** How many entries are still held. */
  readonly size: number
}

/**
 * A new, empty {@link Teardown}. Nothing here is tied to Vue: the owner
 * calls `run` itself when it goes away, a component in `onUnmounted`.
 */
export function createTeardown(): Teardown {
  const held = new Set<() => void>()
  let closed = false

  function add(release: () => void): () => void {
    let done = false
    const once = () => {
      if (done) return
      done = true
      held.delete(once)
      try {
        release()
      } catch {
        // Already gone, for instance a window that closed first.
      }
    }
    if (closed) once()
    else held.add(once)
    return once
  }

  function run(): void {
    closed = true
    for (const release of [...held]) release()
  }

  return {
    add,
    run,
    get size() {
      return held.size
    },
  }
}
