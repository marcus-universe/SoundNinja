/**
 * What the user is told when an audio device fails. The events come from the
 * backend: `sound_error` (`src-tauri/src/audio/playback.rs`) and
 * `record_dropped` (`src-tauri/src/audio/record.rs`).
 */

/** Payload of the `sound_error` event. */
export interface SoundError {
  /**
   * `deviceLost`: the output device went away while sounds played on it.
   * `deviceUnavailable`: it could not be opened for a play.
   */
  kind: 'deviceLost' | 'deviceUnavailable'
  /** Name of the device. `default` (or empty) when the system's default was meant. */
  device: string
  /** What the audio backend said, in its own words (English). */
  detail: string
}

type Translate = (key: string, params?: Record<string, unknown>) => string

/** The event payload as a {@link SoundError}, or `null` when it is not one. */
export function parseSoundError(payload: unknown): SoundError | null {
  if (!payload || typeof payload !== 'object') return null
  const { kind, device, detail } = payload as Record<string, unknown>
  if (kind !== 'deviceLost' && kind !== 'deviceUnavailable') return null
  return {
    kind,
    device: typeof device === 'string' ? device : '',
    detail: typeof detail === 'string' ? detail : '',
  }
}

/** The message for the error dialog: what happened, then the backend's words. */
export function soundErrorText(error: SoundError, t: Translate): string {
  const name = error.device.trim()
  const named = name !== '' && name.toLowerCase() !== 'default'
  const key = error.kind === 'deviceLost'
    ? (named ? 'audioAlert.outputLost' : 'audioAlert.outputLostDefault')
    : (named ? 'audioAlert.outputUnavailable' : 'audioAlert.outputUnavailableDefault')
  const text = t(key, { name })
  const detail = error.detail.trim()
  return detail ? `${text}\n\n${detail}` : text
}

/**
 * Decides whether a sound error is worth another dialog. Every press of a
 * sound button fails while a device is missing, and the same dialog after
 * each one tells nothing new: the same problem is told again only after
 * `repeatAfterMs`.
 */
export function createSoundErrorGate(repeatAfterMs = 30_000, now: () => number = Date.now) {
  let lastKey = ''
  let lastAt = 0
  return (error: SoundError): boolean => {
    const key = `${error.kind}\n${error.device}`
    const at = now()
    if (key === lastKey && at - lastAt < repeatAfterMs) return false
    lastKey = key
    lastAt = at
    return true
  }
}

/**
 * The length of the audio a recording lost, as a number for the message: one
 * decimal, and never "0" for a loss that did happen.
 */
export function formatLostSeconds(seconds: number, locale: string): string {
  const shown = Math.max(0.1, Math.round(seconds * 10) / 10)
  const options = { maximumFractionDigits: 1 }
  try {
    return new Intl.NumberFormat(locale, options).format(shown)
  } catch {
    // A locale code the runtime does not know.
    return new Intl.NumberFormat('en', options).format(shown)
  }
}
