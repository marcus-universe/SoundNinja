/**
 * Ordering of everything that reads or replaces the open project.
 *
 * Two rules keep a project file and the board in memory from drifting apart:
 *
 * 1. Operations run one after another, in the order they were asked for.
 *    An autosave that fires while another project is being opened waits, and
 *    then saves whatever is open by then, with the path that belongs to it.
 * 2. At most one save runs, and at most one more waits behind it. Every
 *    caller that asks for a save while one is running shares that single
 *    follow-up: it starts after the running save and therefore contains
 *    their change.
 *
 * This module knows nothing about boards or files. The store decides what an
 * operation does; this decides when it may run.
 */

/**
 * What a queued operation does to the project. The queue treats all kinds
 * alike; the name is for listeners (`onProjectOp`), which show a save
 * differently from an open. `media` stores a button image in the project
 * file; `restore` puts a backup in place of a damaged file; `sync` brings a
 * folder project and its folder together.
 */
export type ProjectOpKind = 'open' | 'save' | 'saveAs' | 'discard' | 'import' | 'restore' | 'media' | 'sync'

let tail: Promise<unknown> = Promise.resolve()
let queued = 0
let running: ProjectOpKind | null = null
const listeners = new Set<(kind: ProjectOpKind | null) => void>()

function announce(kind: ProjectOpKind | null): void {
  running = kind
  for (const listener of listeners) {
    try { listener(kind) } catch (e) { console.error('Project operation listener failed', e) }
  }
}

/**
 * Runs `work` once every operation queued before it has finished. A failing
 * operation rejects its own promise and does not hold up the ones behind it.
 *
 * `work` must not call `runProjectOp` and wait for the result: that inner
 * operation is queued behind the one waiting for it.
 */
export function runProjectOp<T>(kind: ProjectOpKind, work: () => Promise<T>): Promise<T> {
  queued++
  const run = async (): Promise<T> => {
    announce(kind)
    try {
      return await work()
    } finally {
      queued--
      announce(null)
    }
  }
  const result = tail.then(run, run)
  tail = result.then(() => undefined, () => undefined)
  return result
}

/** True while an operation runs or waits. */
export function projectOpsBusy(): boolean {
  return queued > 0
}

/** The operation running right now, if any. */
export function currentProjectOp(): ProjectOpKind | null {
  return running
}

/** Resolves once every operation queued so far has finished. */
export function whenProjectOpsIdle(): Promise<void> {
  return tail.then(() => undefined)
}

/** Calls `listener` whenever an operation starts (its kind) or ends (null). */
export function onProjectOp(listener: (kind: ProjectOpKind | null) => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

const phaseListeners = new Set<(phase: string) => void>()

/**
 * Says which step the running operation has reached, for whoever shows it.
 * The names are the operation's own; nothing here depends on them.
 */
export function reportProjectPhase(phase: string): void {
  for (const listener of phaseListeners) {
    try { listener(phase) } catch (e) { console.error('Project phase listener failed', e) }
  }
}

/** Calls `listener` with every step reported by {@link reportProjectPhase}. */
export function onProjectPhase(listener: (phase: string) => void): () => void {
  phaseListeners.add(listener)
  return () => { phaseListeners.delete(listener) }
}

/** How far the copying of a project's sounds is. */
export interface CopyProgress {
  done: number
  total: number
}

const COPY_CANCELLED = 'COPY_CANCELLED'

/** True for the error an operation ends with after `cancelCopy`. */
export function isCopyCancelled(e: unknown): boolean {
  return e instanceof Error && e.message === COPY_CANCELLED
}

const copyListeners = new Set<(progress: CopyProgress | null) => void>()
let copying: { cancelled: boolean } | null = null

function tellCopy(progress: CopyProgress | null): void {
  for (const listener of copyListeners) {
    try { listener(progress) } catch (e) { console.error('Copy listener failed', e) }
  }
}

/** Calls `listener` while `runCopy` copies files, and with null when it is over. */
export function onCopyProgress(listener: (progress: CopyProgress | null) => void): () => void {
  copyListeners.add(listener)
  return () => { copyListeners.delete(listener) }
}

/**
 * Runs `work`, which fills a new project folder. Meanwhile `copyStep` tells
 * how far it is and `cancelCopy` ends it. Outside of this a sync cannot be
 * cancelled: it would leave the folder halfway.
 */
export async function runCopy<T>(work: () => Promise<T>): Promise<T> {
  const own = { cancelled: false }
  copying = own
  try {
    return await work()
  } finally {
    if (copying === own) copying = null
    tellCopy(null)
  }
}

/** True while `runCopy` runs. */
export function copyRunning(): boolean {
  return copying != null
}

/** Reports `done` of `total` files copied. Throws when the user has cancelled. */
export function copyStep(done: number, total: number): void {
  if (!copying) return
  if (copying.cancelled) throw new Error(COPY_CANCELLED)
  tellCopy({ done, total })
}

/** Ends the running copy after the file it is at. */
export function cancelCopy(): void {
  if (copying) copying.cancelled = true
}

/**
 * Single-flight wrapper for saving.
 *
 * `request` starts `save` when none is running. While one runs, every further
 * request is folded into one follow-up (their options combined by `merge`)
 * that starts when the running save has ended, whether it succeeded or not.
 * All callers folded into a follow-up get its result.
 */
export function createSaveGate<O>(
  save: (options: O) => Promise<void>,
  merge: (earlier: O, later: O) => O,
): { request: (options: O) => Promise<void>; active: () => boolean } {
  let current: Promise<void> | null = null
  let next: { options: O; promise: Promise<void>; resolve: () => void; reject: (e: unknown) => void } | null = null

  const start = (options: O): Promise<void> => {
    const done = save(options)
    current = done
    const settle = () => {
      current = null
      const follow = next
      if (!follow) return
      next = null
      start(follow.options).then(follow.resolve, follow.reject)
    }
    done.then(settle, settle)
    return done
  }

  return {
    request(options: O): Promise<void> {
      if (!current) return start(options)
      if (next) {
        next.options = merge(next.options, options)
        return next.promise
      }
      let resolve!: () => void
      let reject!: (e: unknown) => void
      const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej })
      next = { options, promise, resolve, reject }
      return promise
    },
    active: () => current != null,
  }
}
