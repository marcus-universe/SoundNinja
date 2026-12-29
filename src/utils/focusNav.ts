/**
 * Where the focus goes when it is moved with the arrow keys or a controller's
 * D-pad: the geometry, without the DOM, so that it can be tested in Node.
 *
 * The app is laid out in two dimensions (a grid of sound buttons, a strip of
 * tabs, a column of navbar icons), so the next control is the one that lies
 * in the pressed direction and closest to the one that has the focus, not
 * the next one in document order. See `useFocusNav` for the DOM side.
 */

export type NavDirection = 'up' | 'down' | 'left' | 'right'

/** A control's box on screen, as `getBoundingClientRect` gives it. */
export interface NavBox {
  left: number
  top: number
  right: number
  bottom: number
}

/** How much farther off the axis counts against a candidate than along it. */
const OFF_AXIS_WEIGHT = 2
/** Boxes this close count as touching (sub-pixel layout, borders). */
const EPSILON = 1

const centerX = (b: NavBox) => (b.left + b.right) / 2
const centerY = (b: NavBox) => (b.top + b.bottom) / 2

/** Distance between two ranges on one axis; 0 when they overlap. */
function gap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  if (bStart > aEnd) return bStart - aEnd
  if (aStart > bEnd) return aStart - bEnd
  return 0
}

/**
 * Whether `box` lies in direction `dir` of `from`. It has to begin beyond
 * the middle of `from` on that axis, so a neighbour that only sticks out a
 * little in that direction is not taken.
 */
function lies(from: NavBox, box: NavBox, dir: NavDirection): boolean {
  switch (dir) {
    case 'right': return box.left >= centerX(from) - EPSILON && centerX(box) > centerX(from) + EPSILON
    case 'left': return box.right <= centerX(from) + EPSILON && centerX(box) < centerX(from) - EPSILON
    case 'down': return box.top >= centerY(from) - EPSILON && centerY(box) > centerY(from) + EPSILON
    case 'up': return box.bottom <= centerY(from) + EPSILON && centerY(box) < centerY(from) - EPSILON
  }
}

/**
 * The index of the box to move to from `from` in direction `dir`, or -1 when
 * there is none.
 *
 * Up and down go to the nearest row in that direction, and in it to the box
 * closest to the column the focus is in: a short row is not jumped over.
 * Left and right stay in the row when anything in it lies that way, and
 * otherwise take the nearest box, the distance across the axis counting
 * double. `column` keeps the focus in the column it started in while it
 * moves up and down through rows of different widths (see {@link stickyColumn}).
 */
export function nextInDirection(
  from: NavBox,
  boxes: readonly NavBox[],
  dir: NavDirection,
  column?: number,
): number {
  const vertical = dir === 'up' || dir === 'down'
  // The column the focus came from stands in for the box's own position
  // across the axis, as a box of no width.
  const across = vertical && column != null
    ? { start: column, end: column }
    : vertical
      ? { start: from.left, end: from.right }
      : { start: from.top, end: from.bottom }
  const found = boxes
    .map((box, i) => ({
      i,
      ok: lies(from, box, dir),
      along: vertical
        ? gap(from.top, from.bottom, box.top, box.bottom)
        : gap(from.left, from.right, box.left, box.right),
      off: vertical
        ? gap(across.start, across.end, box.left, box.right)
        : gap(across.start, across.end, box.top, box.bottom),
      // Ties (a row of equal buttons) go to the one whose middle is closest
      // to where the focus came from.
      centre: vertical
        ? Math.abs(centerX(box) - (column ?? centerX(from)))
        : Math.abs(centerY(box) - centerY(from)),
    }))
    .filter((c) => c.ok)
  if (!found.length) return -1

  let pool = found
  let score: (c: (typeof found)[number]) => number
  if (vertical) {
    // A box that only reaches a little further down (a tall sidebar button
    // beside the last row) is not "below": boxes wholly past the edge come
    // first, and the rest only when there are none.
    const clear = found.filter((c) => dir === 'down'
      ? boxes[c.i]!.top >= from.bottom - EPSILON
      : boxes[c.i]!.bottom <= from.top + EPSILON)
    const rows = clear.length ? clear : found
    const nearest = Math.min(...rows.map((c) => c.along))
    pool = rows.filter((c) => c.along <= nearest + EPSILON)
    score = (c) => c.off + c.centre / 1000
  } else {
    const inRow = found.filter((c) => c.off === 0)
    if (inRow.length) pool = inRow
    score = (c) => c.along + c.off * OFF_AXIS_WEIGHT + c.centre / 1000
  }
  return pool.reduce((best, c) => (score(c) < score(best) ? c : best)).i
}

/**
 * As {@link nextInDirection}, on a board cut into sections (the strip of
 * loose sounds and the groups) that may stand side by side.
 *
 * `sectionOf[i]` is the section of `boxes[i]`, an index into `sections`.
 * Up and down stay in the section while it has rows that way, and then go to
 * the nearest section above or below in the same column. By rows alone the
 * focus would jump to a neighbour whose rows happen to lie a little closer.
 * Left and right go by what is on screen, across sections.
 */
export function nextInSections(
  from: NavBox,
  fromSection: number,
  boxes: readonly NavBox[],
  sectionOf: readonly number[],
  sections: readonly NavBox[],
  dir: NavDirection,
  column?: number,
): number {
  const own = sections[fromSection]
  if (dir === 'left' || dir === 'right' || !own) return nextInDirection(from, boxes, dir, column)

  const within = (section: number) => {
    const at = boxes.map((_, i) => i).filter((i) => sectionOf[i] === section)
    const found = nextInDirection(from, at.map((i) => boxes[i]!), dir, column)
    return found >= 0 ? at[found]! : -1
  }
  const inOwn = within(fromSection)
  if (inOwn >= 0) return inOwn

  const x = column ?? centerX(from)
  const candidates = sections
    .map((box, i) => ({
      i,
      off: gap(x, x, box.left, box.right),
      along: dir === 'down' ? box.top - own.bottom : own.top - box.bottom,
    }))
    .filter((c) => c.i !== fromSection && c.along >= -EPSILON && sectionOf.includes(c.i))
    .sort((a, b) => a.off - b.off || a.along - b.along)
  for (const c of candidates) {
    const at = within(c.i)
    if (at >= 0) return at
  }
  return nextInDirection(from, boxes, dir, column)
}

/**
 * Which `boxes` lie in the columns `area` takes up. Up and down out of a
 * region try these first: the board leads up to the tabs over it, not to a
 * navbar icon beside it that happens to end a little closer.
 */
export function inColumnsOf(area: NavBox, boxes: readonly NavBox[]): number[] {
  return boxes.flatMap((box, i) => (centerX(box) >= area.left && centerX(box) <= area.right ? [i] : []))
}

/**
 * The column to keep while the focus moves up and down: the one it had
 * before the run of vertical moves began. Without it, going down through a
 * short row and back up lands one button off from where it started.
 *
 * `previous` is the column of the last move, or null after a move to the
 * side (which starts a new run).
 */
export function stickyColumn(from: NavBox, dir: NavDirection, previous: number | null): number | null {
  if (dir === 'left' || dir === 'right') return null
  return previous ?? centerX(from)
}

/**
 * The next item in a list that wraps from the end of one row to the start
 * of the next (the board): used when nothing lies to the left or right any
 * more. -1 at the ends of the list.
 */
export function wrapIndex(count: number, at: number, dir: NavDirection): number {
  if (dir === 'right') return at + 1 < count ? at + 1 : -1
  if (dir === 'left') return at > 0 ? at - 1 : -1
  return -1
}

/** The region after (or before) `at`, going round. */
export function cycleIndex(count: number, at: number, backwards: boolean): number {
  if (count <= 0) return -1
  if (at < 0) return backwards ? count - 1 : 0
  return (at + (backwards ? count - 1 : 1)) % count
}

/** A stick held past this counts as a press. */
export const STICK_DEADZONE = 0.5

/** The direction a stick points in, or null inside the dead zone. */
export function stickDirection(x: number, y: number, deadzone = STICK_DEADZONE): NavDirection | null {
  if (Math.hypot(x, y) < deadzone) return null
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left'
  return y > 0 ? 'down' : 'up'
}

/** First repeat of a held direction comes after this… */
export const REPEAT_DELAY_MS = 400
/** …and then one every this. */
export const REPEAT_RATE_MS = 110

/**
 * Turns a held button into presses: one when it goes down, then repeats
 * after {@link REPEAT_DELAY_MS}, every {@link REPEAT_RATE_MS}. Call `tick`
 * with whether the button is down now; it says whether that is a press.
 */
export function createRepeater(delay = REPEAT_DELAY_MS, rate = REPEAT_RATE_MS) {
  let downSince: number | null = null
  let lastFired = 0
  return {
    tick(down: boolean, now: number): boolean {
      if (!down) {
        downSince = null
        return false
      }
      if (downSince == null) {
        downSince = now
        lastFired = now
        return true
      }
      if (now - downSince >= delay && now - lastFired >= rate) {
        lastFired = now
        return true
      }
      return false
    },
  }
}

/**
 * Steam Input can send a D-pad press both as a controller button and as an
 * arrow key. Two moves in the same direction from different sources closer
 * together than this are one press.
 */
export const DOUBLE_INPUT_MS = 90

/** Remembers the last move, to drop the twin a second source sends. */
export function createTwinFilter(window = DOUBLE_INPUT_MS) {
  let last: { dir: NavDirection; source: string; at: number } | null = null
  return {
    /** True when the move should happen; false when it is the twin of the last one. */
    accept(dir: NavDirection, source: string, now: number): boolean {
      const twin = !!last && last.dir === dir && last.source !== source && now - last.at < window
      if (!twin) last = { dir, source, at: now }
      return !twin
    },
  }
}
