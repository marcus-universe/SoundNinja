import { describe, expect, it } from 'vitest'
import {
  nearestFree, normalizeGroupHeight, normalizeSpot, placeFree, readingOrder, rowHeights, snapSpot, stepSpot, type FreeItem, type Spot,
} from './freePlacement'

const item = (id: string, w = 100, h = 40, spot?: Spot): FreeItem => ({ id, w, h, ...(spot ? { spot } : {}) })
const at = (items: FreeItem[], width = 340, align = 0) => Object.fromEntries(
  [...placeFree(items, width, 10, align).spots].map(([id, s]) => [id, [s.x, s.y]]),
)

describe('placeFree', () => {
  it('looks like the ordinary rows until something is placed', () => {
    expect(at([item('a'), item('b', 50), item('c'), item('d', 100, 60), item('e')])).toEqual({
      a: [0, 0], b: [110, 0], c: [170, 0], d: [0, 50], e: [110, 50],
    })
    expect(at([item('a'), item('b')], 340, 1)).toEqual({ a: [130, 0], b: [240, 0] })
    expect(placeFree([], 340, 10)).toEqual({ spots: new Map(), heights: new Map(), height: 0 })
  })

  it('leaves buttons where they were put and fills gaps with new ones', () => {
    const items = [item('a', 100, 40, { x: 200, y: 90 }), item('b', 100, 40, { x: 0, y: 0 }), item('new')]
    expect(at(items)).toEqual({ a: [200, 90], b: [0, 0], new: [110, 0] })
    expect(placeFree(items, 340, 10).height).toBe(130)
  })

  it('never lets buttons overlap when the group gets narrower', () => {
    const items = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => item(`${row}${col}`, 100, 40, { x: col * 110, y: row * 50 })))
    for (const width of [340, 250, 130, 60]) {
      const { spots } = placeFree(items, width, 10)
      const boxes = [...spots.values()]
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
        expect(Math.abs(a.x - b.x) >= 99 || Math.abs(a.y - b.y) >= 39, `${width}`).toBe(true)
      }))
      if (width >= 100) for (const spot of boxes) expect(spot.x + 100).toBeLessThanOrEqual(width)
    }
  })
})

describe('rowHeights', () => {
  const heights = (items: FreeItem[]) => Object.fromEntries(placeFree(items, 340, 10).heights)
  const row = [item('a', 100, 60), item('b', 50), item('c')]

  it('makes the buttons of a row as high as the highest, before and after they are placed', () => {
    expect(heights([...row, item('d'), item('e')])).toEqual({ a: 60, b: 60, c: 60, d: 40, e: 40 })
    const { spots } = placeFree(row, 340, 10)
    // Rounded, as in a project file.
    const placed = row.map((i, n) => ({ ...i, spot: { x: spots.get(i.id)!.x, y: n * 0.1 } }))
    expect(heights(placed)).toEqual({ a: 60, b: 60, c: 60 })
  })

  it('leaves a button alone that stands elsewhere or has no room to grow', () => {
    expect(heights([item('a', 100, 60, { x: 0, y: 0 }), item('b', 50, 40, { x: 110, y: 8 })])).toEqual({ a: 60, b: 40 })
    const tight = [
      item('a', 100, 60, { x: 0, y: 0 }), item('b', 50, 40, { x: 110, y: 0 }),
      item('c', 50, 40, { x: 170, y: 0 }), item('under', 50, 40, { x: 110, y: 50 }),
    ]
    expect(heights(tight)).toEqual({ a: 60, b: 40, c: 60, under: 40 })
    expect(rowHeights([], 10).size).toBe(0)
  })

  it('puts new buttons below the whole row', () => {
    const items = [item('a', 220, 60, { x: 0, y: 0 }), item('b', 100, 40, { x: 230, y: 0 }), item('new')]
    expect(at(items).new).toEqual([0, 70])
  })
})

describe('nearestFree', () => {
  const taken = [{ x: 0, y: 0, w: 100, h: 40 }, { x: 110, y: 0, w: 100, h: 40 }]
  const size = { w: 100, h: 40 }

  it('takes the place asked for when it is free', () => {
    expect(nearestFree({ x: 37, y: 61 }, size, taken, 340, 10)).toEqual({ x: 37, y: 61 })
  })

  it('goes beside or below what is in the way', () => {
    expect(nearestFree({ x: 190, y: 5 }, size, taken, 340, 10)).toEqual({ x: 220, y: 5 })
    expect(nearestFree({ x: 20, y: 30 }, size, taken, 340, 10)).toEqual({ x: 20, y: 50 })
  })

  it('stays inside the group', () => {
    expect(nearestFree({ x: 900, y: -20 }, size, [], 340, 10)).toEqual({ x: 240, y: 0 })
    expect(nearestFree({ x: 0, y: 0 }, size, [{ x: 0, y: 0, w: 120, h: 40 }], 120, 10)).toEqual({ x: 0, y: 50 })
  })
})

describe('snapSpot', () => {
  const taken = [{ x: 50, y: 80, w: 100, h: 40 }]
  it('lines up with a neighbour when it is close, and only then', () => {
    expect(snapSpot({ x: 54, y: 133 }, { w: 60, h: 40 }, taken, 10, 6)).toEqual({ x: 50, y: 130 })
    expect(snapSpot({ x: 70, y: 150 }, { w: 60, h: 40 }, taken, 10, 6)).toEqual({ x: 70, y: 150 })
  })
})

describe('readingOrder', () => {
  it('reads row by row, a slightly crooked row as one', () => {
    const box = (id: string, x: number, y: number) => ({ id, x, y, w: 100, h: 40 })
    expect(readingOrder([box('d', 0, 50), box('b', 110, 0), box('a', 0, 12), box('c', 220, 5)])).toEqual(['a', 'b', 'c', 'd'])
    expect(readingOrder([])).toEqual([])
    expect(readingOrder([{ id: 'flat', x: 0, y: 0, w: 0, h: 0 }])).toEqual(['flat'])
  })
})

describe('stepSpot', () => {
  const size = { w: 100, h: 40 }
  const taken = [{ x: 130, y: 0, w: 100, h: 40 }]
  const step = (from: Spot, dir: 'up' | 'down' | 'left' | 'right') => stepSpot(from, dir, size, taken, 400, 10, 20)

  it('goes a step, past a button in the way, and stops at the edge', () => {
    expect(step({ x: 0, y: 0 }, 'right')).toEqual({ x: 20, y: 0 })
    expect(step({ x: 20, y: 0 }, 'right')).toEqual({ x: 240, y: 0 })
    expect(step({ x: 240, y: 0 }, 'left')).toEqual({ x: 20, y: 0 })
    expect(step({ x: 130, y: 50 }, 'up')).toBeNull()
    expect(step({ x: 300, y: 0 }, 'right')).toBeNull()
    expect(step({ x: 0, y: 0 }, 'up')).toBeNull()
    expect(step({ x: 130, y: 0 }, 'down')).toEqual({ x: 130, y: 50 })
  })
})

describe('values from a file', () => {
  it('takes only what makes sense', () => {
    expect(normalizeSpot({ x: 1.23456, y: 0 })).toEqual({ x: 1.23, y: 0 })
    for (const bad of [null, {}, { x: 1 }, { x: -1, y: 0 }, { x: Number.NaN, y: 0 }, { x: '1', y: 0 }, { x: 1e9, y: 0 }]) {
      expect(normalizeSpot(bad)).toBeUndefined()
    }
    expect(normalizeGroupHeight(20.555)).toBe(20.56)
    expect(normalizeGroupHeight(1e9)).toBe(500)
    for (const bad of [0, -1, null, '20', Number.NaN]) expect(normalizeGroupHeight(bad)).toBeUndefined()
  })

  it('is not confused by a button that brings its old place along', () => {
    const row = [0, 120, 240].map((x) => ({ x, y: 0, w: 100, h: 50 }))
    const button = { id: 'a', x: 900, y: 900, w: 100, h: 50 }
    const spot = nearestFree({ x: 130, y: 5 }, button, row, 500, 20)
    expect(row.some((b) => spot.x < b.x + b.w && b.x < spot.x + 100 && spot.y < 50)).toBe(false)
    expect(stepSpot(button, 'left', button, [{ x: 800, y: 900, w: 90, h: 50 }], 1000, 20, 40)?.x).toBe(680)
  })
})
