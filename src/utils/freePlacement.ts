/**
 * Where the buttons of a group stand when they are placed by hand: the
 * arithmetic, without the DOM, so that it can be tested in Node.
 *
 * A button has a spot, the distance of its top left corner from that of its
 * group. Nothing ever overlaps: a button that no longer fits where it was put
 * (a longer name, a narrower window) is moved down until it does. A button
 * without a spot, like a sound that was just added, takes the first gap.
 */

/** A place in a group. Stored in rem, so that it follows the size of the interface. */
export interface Spot {
  x: number
  y: number
}

/** A button: how large it is, and where it was put, if it was. */
export interface FreeItem {
  id: string
  w: number
  h: number
  spot?: Spot
}

interface Box extends Spot {
  w: number
  h: number
}

/** Edges this close (px) touch. Spots are rounded when they are stored. */
const EPSILON = 0.6
/** Tops this close (px) make a row. */
const SAME_ROW = 1.5
/** Far more than any board needs, and far from where numbers lose precision. */
const LARGEST_SPOT = 10_000
/** The tallest a group can be made, in rem. */
const TALLEST_GROUP = 500

/** A spot read from a project file or sent by another device; anything else is none. */
export function normalizeSpot(value: unknown): Spot | undefined {
  const { x, y } = (value ?? {}) as Partial<Spot>
  if (typeof x !== 'number' || typeof y !== 'number') return undefined
  if (!(x >= 0 && x <= LARGEST_SPOT && y >= 0 && y <= LARGEST_SPOT)) return undefined
  return { x: round(x), y: round(y) }
}

/** The height of a group, in rem; anything that is none means "as high as its buttons". */
export function normalizeGroupHeight(value: unknown): number | undefined {
  if (typeof value !== 'number' || !(value > 0)) return undefined
  return round(Math.min(value, TALLEST_GROUP))
}

function round(n: number): number {
  return Math.round(n * 100) / 100
}

/** Whether the boxes share any area, or stand closer than `gap`. */
function collide(a: Box, b: Box, gap = 0): boolean {
  return a.x < b.x + b.w + gap - EPSILON && b.x < a.x + a.w + gap - EPSILON
    && a.y < b.y + b.h + gap - EPSILON && b.y < a.y + a.h + gap - EPSILON
}

function inside(spot: Spot, w: number, width: number): Spot {
  return { x: Math.max(0, Math.min(spot.x, width - w)), y: Math.max(0, spot.y) }
}

/** The first gap from the top, left to right. */
function firstGap(item: FreeItem, taken: readonly Box[], width: number, gap: number): Spot {
  const ys = [0, ...taken.map((b) => b.y + b.h + gap)].sort((a, b) => a - b)
  const xs = [0, ...taken.map((b) => b.x + b.w + gap)].sort((a, b) => a - b)
  for (const y of ys) {
    for (const x of xs) {
      if (x > 0 && x + item.w > width + EPSILON) break
      const box = { x, y, w: item.w, h: item.h }
      if (!taken.some((b) => collide(box, b, gap))) return { x, y }
    }
  }
  return { x: 0, y: ys[ys.length - 1]! }
}

/** Rows like those of a group that is not arranged by hand. */
function inRows(items: readonly FreeItem[], width: number, gap: number, align: number): Map<string, Spot> {
  const spots = new Map<string, Spot>()
  let row: FreeItem[] = []
  let used = 0
  let y = 0
  const finish = () => {
    let x = Math.max(0, width - used) * align
    for (const item of row) {
      spots.set(item.id, { x, y })
      x += item.w + gap
    }
    y += Math.max(0, ...row.map((item) => item.h)) + gap
    row = []
    used = 0
  }
  for (const item of items) {
    if (row.length && used + gap + item.w > width + EPSILON) finish()
    used += (row.length ? gap : 0) + item.w
    row.push(item)
  }
  finish()
  return spots
}

/**
 * How high each button is drawn: those with the same top edge are as high as
 * the highest of them, as in ordinary rows. A button that would come too close
 * to what stands below it keeps its own height.
 */
export function rowHeights(boxes: readonly (Box & { id: string })[], gap: number): Map<string, number> {
  const heights = new Map<string, number>()
  const rest = [...boxes].sort((a, b) => a.y - b.y)
  while (rest.length) {
    const end = rest.findIndex((b) => b.y > rest[0]!.y + SAME_ROW)
    const row = rest.splice(0, end < 0 ? rest.length : end)
    const highest = Math.max(...row.map((b) => b.h))
    for (const b of row) {
      const below = { ...b, y: b.y + b.h, h: highest - b.h + gap }
      const free = highest - b.h < EPSILON || !boxes.some((o) => o.y > b.y + SAME_ROW && collide(below, o))
      heights.set(b.id, free ? highest : b.h)
    }
  }
  return heights
}

export interface Placement {
  spots: Map<string, Spot>
  /** How high the buttons are drawn, see `rowHeights`. */
  heights: Map<string, number>
  /** How far down the lowest button reaches. */
  height: number
}

/**
 * Places the buttons of one group that is `width` wide. `align` is where
 * rows begin as long as nothing was placed by hand: 0 left, 1 right.
 */
export function placeFree(items: readonly FreeItem[], width: number, gap: number, align = 0): Placement {
  let spots: Map<string, Spot>
  const heightsNow = () => rowHeights(
    items.flatMap((item) => (spots.has(item.id) ? [{ id: item.id, w: item.w, h: item.h, ...spots.get(item.id)! }] : [])),
    gap,
  )
  if (!items.some((item) => item.spot)) {
    spots = inRows(items, width, gap, align)
  } else {
    spots = new Map()
    const taken: Box[] = []
    const put = (item: FreeItem, spot: Spot) => {
      spots.set(item.id, spot)
      taken.push({ ...spot, w: item.w, h: item.h })
    }
    const placed = items.filter((item) => item.spot)
      .sort((a, b) => a.spot!.y - b.spot!.y || a.spot!.x - b.spot!.x)
    for (const item of placed) {
      const spot = inside(item.spot!, item.w, width)
      for (;;) {
        const inTheWay = taken.filter((b) => collide({ ...spot, w: item.w, h: item.h }, b))
        if (!inTheWay.length) break
        spot.y = Math.max(...inTheWay.map((b) => b.y + b.h)) + gap
      }
      put(item, spot)
    }
    // Below a button means below its row, which may be higher than itself.
    const drawn = heightsNow()
    placed.forEach((item, i) => { taken[i]!.h = drawn.get(item.id)! })
    for (const item of items) if (!item.spot) put(item, firstGap(item, taken, width, gap))
  }
  const height = Math.max(0, ...items.map((item) => spots.get(item.id)!.y + item.h))
  return { spots, heights: heightsNow(), height }
}

/**
 * The free place closest to `wish` for a button of the given size. `taken`
 * are the other buttons of the group; it may touch them but not cover them.
 */
export function nearestFree(wish: Spot, size: { w: number; h: number }, taken: readonly Box[], width: number, gap: number): Spot {
  const fits = (spot: Spot) => !taken.some((b) => collide({ ...size, ...spot }, b))
  const want = inside(wish, size.w, width)
  if (fits(want)) return want
  // Asked for many times a second while dragging: the closest neighbours are
  // enough nearly always, all of them are a last resort.
  const close = [...taken]
    .sort((a, b) => Math.hypot(a.x - want.x, a.y - want.y) - Math.hypot(b.x - want.x, b.y - want.y))
    .slice(0, 16)
  const best = closestPlace(want, size, close, width, gap, fits)
    ?? (taken.length > close.length ? closestPlace(want, size, taken, width, gap, fits) : undefined)
  // Below everything there is always room.
  return best ?? { x: want.x, y: Math.max(0, ...taken.map((b) => b.y + b.h + gap)) }
}

/** The place closest to `want` that lines up with one of `beside`. */
function closestPlace(
  want: Spot,
  size: { w: number; h: number },
  beside: readonly Box[],
  width: number,
  gap: number,
  fits: (spot: Spot) => boolean,
): Spot | undefined {
  const most = Math.max(0, width - size.w)
  const xs = new Set([want.x])
  const ys = new Set([want.y])
  for (const b of beside) {
    for (const x of [b.x - gap - size.w, b.x + b.w + gap]) if (x >= 0 && x <= most + EPSILON) xs.add(x)
    for (const y of [b.y - gap - size.h, b.y + b.h + gap]) if (y >= 0) ys.add(y)
  }
  const places = [...xs].flatMap((x) => [...ys].map((y) => ({ x, y, far: Math.hypot(x - want.x, y - want.y) })))
    .sort((a, b) => a.far - b.far)
  const best = places.find(fits)
  return best && { x: best.x, y: best.y }
}

/** Pulls a spot onto the edges of the other buttons and the usual gap beside them when it is within `reach` px. */
export function snapSpot(wish: Spot, size: { w: number; h: number }, taken: readonly Box[], gap: number, reach: number): Spot {
  const pull = (at: number, lines: number[]) => {
    let best = at
    let least = reach
    for (const line of lines) {
      const far = Math.abs(line - at)
      if (far <= least) {
        least = far
        best = line
      }
    }
    return Math.max(0, best)
  }
  return {
    x: pull(wish.x, [0, ...taken.flatMap((b) => [b.x, b.x + b.w - size.w, b.x + b.w + gap, b.x - gap - size.w])]),
    y: pull(wish.y, [0, ...taken.flatMap((b) => [b.y, b.y + b.h - size.h, b.y + b.h + gap, b.y - gap - size.h])]),
  }
}

/**
 * The ids as one reads them: row by row, left to right. What begins above the
 * middle of the first button of a row belongs to that row.
 */
export function readingOrder(boxes: readonly (Box & { id: string })[]): string[] {
  const rest = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)
  const out: string[] = []
  while (rest.length) {
    const middle = rest[0]!.y + rest[0]!.h / 2
    const end = rest.findIndex((b) => b.y >= middle)
    const row = rest.splice(0, end < 1 ? (end === 0 ? 1 : rest.length) : end)
    out.push(...row.sort((a, b) => a.x - b.x).map((b) => b.id))
  }
  return out
}

/**
 * One step with an arrow key: `step` further, or past the button in the way.
 * Null when there is no room in that direction.
 */
export function stepSpot(
  from: Spot,
  dir: 'up' | 'down' | 'left' | 'right',
  size: { w: number; h: number },
  taken: readonly Box[],
  width: number,
  gap: number,
  step: number,
): Spot | null {
  const axis = dir === 'left' || dir === 'right' ? 'x' : 'y'
  const sign = dir === 'left' || dir === 'up' ? -1 : 1
  const most = axis === 'x' ? Math.max(0, width - size.w) : Number.POSITIVE_INFINITY
  const spot = { ...from }
  spot[axis] = Math.min(most, Math.max(0, spot[axis] + sign * step))
  if (spot[axis] === from[axis]) return null
  for (;;) {
    const blocker = taken.find((b) => collide({ ...size, ...spot }, b))
    if (!blocker) return spot
    const extent = axis === 'x' ? 'w' : 'h'
    const next = sign > 0 ? blocker[axis] + blocker[extent] + gap : blocker[axis] - gap - size[extent]
    if (next < 0 || next > most + EPSILON) return null
    spot[axis] = next
  }
}
