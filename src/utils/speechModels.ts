/** A speech model as `get_speech_status` describes it for one language. */
export interface SpeechModel {
  id: string
  label: string
  pageUrl: string
  /** Knows the language of the app. */
  speaks: boolean
  /** The one to suggest for the language. */
  recommended: boolean
  /** Downloaded for the language. */
  ready: boolean
  /** Size of the download. */
  bytes: number
}

/**
 * The model voice search works with: the one the user picked, as long as it
 * knows the language. Without a pick the suggested one, but one that is
 * downloaded comes before one that is not, so that a model from an earlier
 * version keeps working.
 */
export function chosenModel(models: readonly SpeechModel[], picked: string): SpeechModel | undefined {
  const usable = models.filter((model) => model.speaks)
  return usable.find((model) => model.id === picked)
    ?? usable.find((model) => model.recommended && model.ready)
    ?? usable.find((model) => model.ready)
    ?? usable.find((model) => model.recommended)
}

/** A download size to read: `122 MB`, written the way of the language. */
export function megabytes(bytes: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 0 })
    .format(bytes / 1_000_000)
}
