/**
 * What the Record Editor's status line says while the stem engine works.
 *
 * The backend reports each step with a stage name, a percentage and an
 * English note written for its log. The status line shows the step in the
 * user's language, so the stage is mapped to a locale key here and the note
 * is used only for a stage this table does not know yet.
 */

/** One `stems_progress` event from the backend. */
export interface StemsProgress {
  stage: string
  percent: number
  message: string
}

/** A locale key and, for a step that counts, the percentage to put in it. */
export interface StemsStatusLine {
  key: string
  count?: number
}

/**
 * The line for one progress event: a key to translate, a plain text for an
 * unknown stage, or `null` when the line should be empty (a step is over).
 */
export function stemsStatusLine(progress: StemsProgress): StemsStatusLine | string | null {
  const percent = Math.max(0, Math.min(100, Math.round(Number(progress.percent) || 0)))
  switch (progress.stage) {
    case 'download':
      // The last download event only says the model is there.
      return percent >= 100 ? null : { key: 'recordEditor.stemsDownloading' }
    case 'load':
      return { key: 'recordEditor.stemsLoading' }
    case 'start':
      return { key: 'recordEditor.stemsPreparing' }
    case 'infer':
      return { key: 'recordEditor.stemsPercent', count: percent }
    case 'done':
      return null
    default:
      return progress.message || progress.stage || null
  }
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
