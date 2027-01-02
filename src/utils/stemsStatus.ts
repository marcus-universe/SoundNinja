/**
 * What the Record Editor shows while the stem engine works: a text for the
 * step it is at, how far it is and how long the rest takes.
 *
 * The backend reports each step with a stage name, a percentage and an
 * English note written for its log. The stage is mapped to a locale key here
 * and the note is used only for a stage this table does not know yet.
 */

/** One `stems_progress` event from the backend. */
export interface StemsProgress {
  stage: string
  percent: number
  message: string
  /** Where `percent` will be after the block the model is at now. */
  nextPercent?: number
  /**
   * Seconds a block takes, and the rest. During the first block both come from
   * the separation before; on the very first one the rest is missing and the
   * time for the block is a rough guess.
   */
  blockSeconds?: number
  secondsLeft?: number
  /** The graphics card computes. */
  onCard?: boolean
}

/**
 * The text for one progress event: a key to translate, `{ text }` for an
 * unknown stage, or `null` when a step is over.
 */
export function stemsStatusLine(progress: StemsProgress): { key: string } | { text: string } | null {
  switch (progress.stage) {
    case 'download':
      // The last download event only says the model is there.
      return progress.percent >= 100 ? null : { key: 'recordEditor.stemsDownloading' }
    case 'load':
      return { key: 'recordEditor.stemsLoading' }
    case 'infer':
      return { key: progress.onCard ? 'recordEditor.stemsOnCard' : 'recordEditor.stemsPreparing' }
    case 'check':
      return { key: 'recordEditor.stemsTryingCard' }
    case 'done':
      return null
    default: {
      const text = progress.message || progress.stage
      return text ? { text } : null
    }
  }
}

/** What the progress bar shows. `null`: not known. */
export interface StemsShown {
  percent: number | null
  secondsLeft: number | null
}

/**
 * How far the work is `since` seconds after the event arrived.
 *
 * The model says nothing while it works on a block, which takes seconds. The
 * time a block takes tells how far it must be by now, so the bar moves
 * evenly. It waits just before the end of the block when one takes longer.
 */
export function stemsShown(progress: StemsProgress, since: number): StemsShown {
  if (progress.stage === 'download') return { percent: inPercent(progress.percent), secondsLeft: null }
  const { percent, nextPercent, blockSeconds, secondsLeft } = progress
  if (progress.stage !== 'infer' || !blockSeconds) return { percent: null, secondsLeft: null }
  const part = Math.min(0.95, Math.max(0, since) / blockSeconds)
  return {
    percent: inPercent(percent + ((nextPercent ?? percent) - percent) * part),
    secondsLeft: secondsLeft == null ? null : Math.max(0, secondsLeft - part * blockSeconds),
  }
}

function inPercent(value: number): number {
  return Math.min(100, Math.max(0, Number(value) || 0))
}

/** A time span for reading: `25 sec`, `3 min 10 sec`. Rounded, so that it does not flicker. */
export function formatSpan(seconds: number, locale?: string): string {
  const step = seconds > 90 ? 10 : seconds > 20 ? 5 : 1
  const total = Math.max(1, Math.ceil(seconds / step) * step)
  const write = (value: number, unit: 'minute' | 'second') =>
    new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(value)
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  // From ten minutes on the seconds say nothing.
  if (minutes >= 10) return write(Math.ceil(total / 60), 'minute')
  return [minutes ? write(minutes, 'minute') : '', rest ? write(rest, 'second') : ''].filter(Boolean).join(' ')
}

/** Marks the error a build without the stem engine answers with. */
export const STEMS_ENGINE_UNAVAILABLE = 'STEMS_ENGINE_UNAVAILABLE'

/** Whether an error says that this build has no stem engine. */
export function isStemsEngineMissing(error: unknown): boolean {
  return String(error).includes(STEMS_ENGINE_UNAVAILABLE)
}

/** Memory in bytes: what is free and what a separation needs. */
export interface StemsMemory {
  free: number
  needed: number
}

/** The numbers in the error of a separation that did not start for lack of memory, `null` for any other error. */
export function stemsMemoryShort(error: unknown): StemsMemory | null {
  const found = /STEMS_LOW_MEMORY:(\d+):(\d+)/.exec(String(error))
  return found ? { free: Number(found[1]), needed: Number(found[2]) } : null
}
