/**
 * Where the groups of a tab go when they do not all take the full width: the
 * arithmetic, without the DOM, so that it can be tested in Node.
 *
 * The board is cut into twelve columns. Every group goes to the highest free
 * place, in the order of the board, so a group slides up beside or under a
 * shorter one. A group with a width of its own keeps it; one without takes
 * the width of the gap it lands in. With no widths set every group is a full
 * row, which is what the board looked like before groups had widths.
 *
 * CSS masonry would do this natively but is not in all three web views yet.
 */

/** The board is this many columns wide. */
export const GROUP_COLUMNS = 12

/** The widths a group snaps to, in columns: 1/4, 1/3, 1/2, 2/3, 3/4, full. */
export const GROUP_WIDTHS = [3, 4, 6, 8, 9, 12] as const

/** Every width there is, for boards that are arranged by hand. */
export const ANY_GROUP_WIDTH = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const

/** The smallest width a project file may name. */
const MIN_WIDTH = GROUP_WIDTHS[0]

/** Levels closer than this (px) count as the same height. */
const EPSILON = 0.5

/** A width read from a project file or sent by another device; anything else is "automatic". */
export function normalizeGroupWidth(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : Number.NaN
  if (!Number.isInteger(n) || n < MIN_WIDTH || n > GROUP_COLUMNS) return undefined
  return n
}

export interface PackItem {
  id: string
  /** Columns the group asks for. Missing: the width of the gap it lands in. */
  width?: number
  /** Height in px at the width the group has now. */
  height: number
}

export interface PackedGroup {
  id: string
  /** First column, from 0. */
  start: number
  /** How many columns it covers. */
  span: number
  /** Distance from the top in px. */
  top: number
}

export interface PackResult {
  groups: PackedGroup[]
  /** Height of the whole arrangement in px, without a gap at the end. */
  height: number
}

/**
 * The fewest columns a group may have on a board `boardWidth` px wide so
 * that `cardWidth` px (one button and the group's padding) still fit. More
 * than half the board means there is no room for two side by side: then it
 * is all twelve, and the groups are stacked.
 */
export function minimumSpan(boardWidth: number, cardWidth: number, gap: number): number {
  if (!(boardWidth > 0)) return GROUP_COLUMNS
  const column = (boardWidth + gap) / GROUP_COLUMNS
  const span = Math.max(1, Math.ceil((cardWidth + gap) / column - 1e-6))
  return span > GROUP_COLUMNS / 2 ? GROUP_COLUMNS : span
}

/** Runs of neighbouring columns that are free from `level` down. */
function freeRuns(skyline: readonly number[], level: number): { start: number; span: number }[] {
  const runs: { start: number; span: number }[] = []
  let start = -1
  for (let c = 0; c <= skyline.length; c++) {
    const free = c < skyline.length && skyline[c]! <= level + EPSILON
    if (free && start < 0) start = c
    if (!free && start >= 0) {
      runs.push({ start, span: c - start })
      start = -1
    }
  }
  return runs
}

/**
 * Places the groups in the order given. What one group gets depends only on
 * the ones before it, so measuring the heights again at the new widths and
 * packing once more settles after a few rounds.
 */
export function packGroups(items: readonly PackItem[], gap: number, minSpan = MIN_WIDTH as number): PackResult {
  const least = Math.min(GROUP_COLUMNS, Math.max(1, minSpan))
  // Per column: where the next group may begin.
  const skyline = new Array<number>(GROUP_COLUMNS).fill(0)
  const groups: PackedGroup[] = []
  for (const item of items) {
    const want = item.width == null ? null : Math.min(GROUP_COLUMNS, Math.max(least, item.width))
    const levels = [...new Set(skyline)].sort((a, b) => a - b)
    let place = { start: 0, span: want ?? GROUP_COLUMNS, top: levels[levels.length - 1]! }
    for (const level of levels) {
      const run = freeRuns(skyline, level).find((r) => r.span >= (want ?? least))
      if (!run) continue
      place = { start: run.start, span: want ?? run.span, top: level }
      break
    }
    // Columns a hair lower than the level (sub-pixel heights) must not overlap.
    for (let c = place.start; c < place.start + place.span; c++) place.top = Math.max(place.top, skyline[c]!)
    groups.push({ id: item.id, ...place })
    const bottom = place.top + item.height + gap
    for (let c = place.start; c < place.start + place.span; c++) skyline[c] = bottom
  }
  return { groups, height: groups.length ? Math.max(...skyline) - gap : 0 }
}

/** The width to snap to for a group dragged to `px` on a board `boardWidth` px wide. */
export function snapGroupWidth(px: number, boardWidth: number, gap: number, minSpan = 1, widths: readonly number[] = GROUP_WIDTHS): number {
  const columns = (px + gap) / ((boardWidth + gap) / GROUP_COLUMNS)
  const allowed = widths.filter((w) => w >= minSpan)
  if (!allowed.length) return GROUP_COLUMNS
  return allowed.reduce<number>((best, w) => (Math.abs(w - columns) < Math.abs(best - columns) ? w : best), allowed[0]!)
}

/** The next width up or down from `current`, for the arrow keys. */
export function stepGroupWidth(current: number, step: 1 | -1, minSpan = 1, widths: readonly number[] = GROUP_WIDTHS): number {
  const allowed = widths.filter((w) => w >= minSpan)
  if (!allowed.length) return GROUP_COLUMNS
  if (step > 0) return allowed.find((w) => w > current) ?? allowed[allowed.length - 1]!
  return [...allowed].reverse().find((w) => w < current) ?? allowed[0]!
}
