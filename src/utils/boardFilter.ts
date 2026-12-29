/**
 * Which sounds the search and the filters leave on the board, and what the
 * search field suggests while someone types.
 *
 * Text matches the name of a sound without regard to case and accents. Tags
 * are joined with "or", file types too, and the three (text, tags, types)
 * with "and".
 */
import type { SoundFile, SoundTag } from '~/utils/db'
import { foldText, matchesWords, queryWords } from '~/utils/settingsSearch'

/** What the board is narrowed down to. Empty parts let everything through. */
export interface BoardFilter {
  text: string
  tagIds: readonly string[]
  /** Lower case, without the dot (see `fileType`). */
  types: readonly string[]
}

/** The type of an audio file by its name: `mp3`, `wav`, … Empty when the name has no ending. */
export function fileType(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? ''
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/** Folded and without spaces and punctuation, so that "alf" finds "A L F". */
function squeeze(text: string): string {
  return foldText(text).replace(/[^\p{L}\p{N}]+/gu, '')
}

/** How many letters have to be changed, added or left out to turn `a` into `b`. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    row = next
  }
  return row[b.length]!
}

/**
 * The name that was meant by a spoken search. Speech recognition is often off
 * by a letter or two ("sad drombone"), which finds nothing. When no name
 * contains the text, the closest one takes its place, as long as no more than
 * a quarter of it differs; otherwise the text stays as it was heard.
 */
export function spokenName(text: string, names: readonly string[]): string {
  const heard = squeeze(text)
  if (!heard || names.some((name) => squeeze(name).includes(heard))) return text
  let best = text
  let least = Infinity
  for (const name of names) {
    const folded = squeeze(name)
    const off = distance(heard, folded)
    if (off < least && off <= Math.max(heard.length, folded.length) / 4) {
      least = off
      best = name
    }
  }
  return best
}

/** The sounds that pass. The list itself comes back when nothing is filtered. */
export function filterBoard(files: SoundFile[], filter: BoardFilter): SoundFile[] {
  let out = files
  if (filter.tagIds.length) {
    const want = new Set(filter.tagIds)
    out = out.filter((f) => (f.tagIds ?? []).some((id) => want.has(id)))
  }
  if (filter.types.length) {
    const want = new Set(filter.types)
    out = out.filter((f) => want.has(fileType(f.path)))
  }
  const words = queryWords(filter.text)
  if (!words.length) return out
  const squeezed = squeeze(filter.text)
  return out.filter((f) => matchesWords(words, [f.name])
    || (squeezed !== '' && squeeze(f.name ?? '').includes(squeezed)))
}

/** The file types on the board with how many sounds have each, the most frequent first. */
export function fileTypesIn(files: readonly SoundFile[]): { type: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const f of files) {
    const type = fileType(f.path)
    if (type) counts.set(type, (counts.get(type) ?? 0) + 1)
  }
  return [...counts]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type))
}

/**
 * One line of the suggestion list. `sound` and `word` put `value` into the
 * search field; `tag` (an id) and `type` switch that filter on.
 */
export interface Suggestion {
  kind: 'word' | 'sound' | 'tag' | 'type'
  value: string
  label: string
  color?: string
}

/** How well a name fits: 0 starts with the query, 1 every word starts a word of it, 2 found anywhere. */
function rankOf(folded: string, query: string, words: readonly string[]): number {
  if (folded.startsWith(query)) return 0
  const parts = folded.split(/[^\p{L}\p{N}]+/u)
  return words.every((w) => parts.some((p) => p.startsWith(w))) ? 1 : 2
}

/**
 * Suggestions for what has been typed so far, taken from the project itself:
 * words that several sounds have in their names, sounds, tags and file types.
 * Nothing is suggested for an empty field, and nothing that is there already.
 */
export function suggest(
  files: readonly SoundFile[],
  tags: readonly SoundTag[],
  filter: BoardFilter,
  limit = 8,
): Suggestion[] {
  const words = queryWords(filter.text)
  if (!words.length) return []
  const query = words.join(' ')
  const last = words[words.length - 1]!
  const before = words.slice(0, -1)

  const names = files
    .map((f) => ({ name: f.name ?? '', folded: foldText(f.name ?? '') }))
    .filter((n) => n.folded && matchesWords(words, [n.name]))

  // The word being typed, completed with those the names have in common.
  const shared = new Map<string, { text: string; count: number }>()
  for (const { name } of names) {
    const own = new Set<string>()
    for (const text of name.split(/[^\p{L}\p{N}]+/u)) {
      const folded = foldText(text)
      if (!folded.startsWith(last) || folded === last || own.has(folded)) continue
      own.add(folded)
      const known = shared.get(folded)
      if (known) known.count++
      else shared.set(folded, { text, count: 1 })
    }
  }
  const wordRows: Suggestion[] = [...shared.values()]
    .filter((w) => w.count > 1)
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text))
    .slice(0, 2)
    .map((w) => {
      const value = [...before, w.text].join(' ')
      return { kind: 'word', value, label: value }
    })

  const tagRows: Suggestion[] = tags
    .filter((t) => !filter.tagIds.includes(t.id) && foldText(t.name).includes(query))
    .slice(0, 2)
    .map((t) => ({ kind: 'tag', value: t.id, label: t.name, color: t.color }))

  const typeRows: Suggestion[] = fileTypesIn(files)
    .filter(({ type }) => !filter.types.includes(type) && type.startsWith(query.replace(/^\./, '') || ' '))
    .slice(0, 2)
    .map(({ type }) => ({ kind: 'type', value: type, label: type.toUpperCase() }))

  const seen = new Set([query, ...wordRows.map((w) => foldText(w.label))])
  const room = Math.max(1, limit - wordRows.length - tagRows.length - typeRows.length)
  const soundRows: Suggestion[] = names
    .map((n) => ({ ...n, rank: rankOf(n.folded, query, words) }))
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
    .filter((n) => !seen.has(n.folded) && !!seen.add(n.folded))
    .slice(0, room)
    .map((n) => ({ kind: 'sound', value: n.name, label: n.name }))

  return [...wordRows, ...soundRows, ...tagRows, ...typeRows]
}
