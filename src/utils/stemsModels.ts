import { megabytes } from './speechModels'

/** A model for stem separation as `get_stems_status` describes it. */
export interface StemsModel {
  id: string
  label: string
  pageUrl: string
  /** Size of the download. */
  bytes: number
  /** Downloaded. */
  ready: boolean
}

/** Where a separation computes: on the faster of the two, the graphics card or the processor. */
export const STEMS_DEVICES = ['auto', 'gpu', 'cpu'] as const
export type StemsDevice = typeof STEMS_DEVICES[number]

/** What came out when the graphics card was tried with a model. */
export type StemsCardResult = 'right' | 'wrong' | 'failed' | 'slow' | 'crashed'

/** What this computer has to compute with, from `get_stems_hardware`. */
export interface StemsHardware {
  cores: number
  /** Threads that are used without a setting. */
  usualThreads: number
  hasCard: boolean
  models: {
    id: string
    card: StemsCardResult | null
    /** Seconds for each second of audio, once it was measured. */
    processorPace: number | null
    cardPace: number | null
  }[]
}

export function asStemsDevice(value: unknown): StemsDevice {
  return STEMS_DEVICES.find((device) => device === value) ?? 'auto'
}

/** A number of threads from the settings, 0 when it is left to the app. */
export function asThreads(value: unknown): number {
  const threads = Math.floor(Number(value))
  return threads > 0 && threads <= 1024 ? threads : 0
}

/**
 * The model to separate with: the one the user picked, as long as it is
 * there, or else one that is. Without any the one to download: the pick, or
 * the first, which is the one to suggest.
 */
export function chosenStemsModel(models: readonly StemsModel[], picked: string): StemsModel | undefined {
  const pick = models.find((model) => model.id === picked)
  return (pick?.ready ? pick : undefined)
    ?? models.find((model) => model.ready)
    ?? pick
    ?? models[0]
}

/** Size and purpose of a model in one line. */
export function describeStemsModel(model: StemsModel, t: (key: string) => string, locale: string): string {
  const what = {
    'bs-roformer': t('settings.performance.stemsRoformer'),
    demucs: t('settings.performance.stemsDemucs'),
  }[model.id]
  return [megabytes(model.bytes, locale), what].filter(Boolean).join(' · ')
}
