/**
 * Sounds that are on the board more than once: which button of a group stays,
 * and what it takes over from the others. Which files are the same is found
 * out by the backend.
 */
import { mergeSoundInto, type ProjectConfig, type SoundFile } from '~/utils/db'

/** One group as the backend reports it. */
export interface DuplicateFiles {
  size: number
  /** Bytes there are to gain on disk. */
  wasted: number
  paths: string[]
}

export interface DuplicateGroup {
  size: number
  wasted: number
  sounds: SoundFile[]
  /** Path of the sound that stays. */
  keep: string
  /** Whether this group is merged at all. */
  merge: boolean
}

/** How much work went into a button: that one should be the one that stays. */
function weight(sound: SoundFile): number {
  const tabs = (sound.tabs ?? []).filter((tab) => tab !== 'All').length
  return tabs + (sound.tagIds?.length ?? 0) + (sound.gifId ? 2 : 0) + (sound.color ? 2 : 0)
}

/** The groups to show, each with a proposal for the sound that stays. */
export function duplicateGroups(files: readonly SoundFile[], found: readonly DuplicateFiles[]): DuplicateGroup[] {
  const byPath = new Map(files.map((f) => [f.path, f]))
  return found.flatMap(({ size, wasted, paths }) => {
    const sounds = paths.flatMap((path) => byPath.get(path) ?? [])
    if (sounds.length < 2) return []
    // The first of the best: the order of the board decides a draw.
    const best = sounds.reduce((a, b) => (weight(b) > weight(a) ? b : a))
    return [{ size, wasted, sounds, keep: best.path, merge: true }]
  })
}

/**
 * Turns each chosen group into one sound. It appears in every tab the others
 * were in, at their place, and gets their tags and their shortcuts. Returns
 * how many buttons are gone.
 */
export function mergeDuplicates(config: ProjectConfig, groups: readonly DuplicateGroup[]): number {
  const gone = new Set<string>()
  const idOf = new Map<string, string>()
  for (const group of groups) {
    if (!group.merge) continue
    const sounds = config.files.filter((f) => group.sounds.some((s) => s.path === f.path))
    const keep = sounds.find((f) => f.path === group.keep)
    if (!keep) continue
    for (const extra of sounds) {
      if (extra === keep) continue
      mergeSoundInto(keep, extra)
      gone.add(extra.path)
      if (extra.id && keep.id) idOf.set(extra.id, keep.id)
    }
  }
  if (!gone.size) return 0
  config.files = config.files.filter((f) => !gone.has(f.path))

  const { settings } = config
  settings.soundHotkeys = (settings.soundHotkeys ?? [])
    .map((row) => ({ ...row, soundId: idOf.get(row.soundId) ?? row.soundId }))
  // One key of the controller per sound: its own comes before an inherited one.
  const midi = settings.soundMidi ?? []
  const taken = new Set(midi.filter((row) => !idOf.has(row.soundId)).map((row) => row.soundId))
  settings.soundMidi = midi.flatMap((row) => {
    const next = idOf.get(row.soundId)
    if (!next) return [row]
    if (taken.has(next)) return []
    taken.add(next)
    return [{ ...row, soundId: next }]
  })
  return gone.size
}

/** `1.4 MB`, `230 KB`. */
export function sizeText(bytes: number, locale?: string): string {
  const [value, unit] = bytes >= 1024 * 1024 ? [bytes / (1024 * 1024), 'MB'] : [bytes / 1024, 'KB']
  const digits = unit === 'MB' && value < 100 ? 1 : 0
  return `${value.toLocaleString(locale, { maximumFractionDigits: digits })} ${unit}`
}
