import { describe, expect, it } from 'vitest'
import {
  minimumSpan,
  normalizeGroupWidth,
  packGroups,
  snapGroupWidth,
  stepGroupWidth,
  type PackItem,
} from './groupPacking'

const item = (id: string, height: number, width?: number): PackItem => ({ id, height, ...(width ? { width } : {}) })
const places = (items: PackItem[], gap = 10, min = 3) =>
  packGroups(items, gap, min).groups.map((g) => [g.id, g.start, g.span, g.top])

describe('packGroups', () => {
  it('stacks full rows when no group has a width', () => {
    expect(places([item('a', 100), item('b', 50), item('c', 20)])).toEqual([
      ['a', 0, 12, 0], ['b', 0, 12, 110], ['c', 0, 12, 170],
    ])
  })

  it('moves the next group up into the space beside a narrow one', () => {
    expect(places([item('a', 100, 4), item('b', 60), item('c', 50)])).toEqual([
      // c lands under b, which is the shorter of the two.
      ['a', 0, 4, 0], ['b', 4, 8, 0], ['c', 4, 8, 70],
    ])
  })

  it('leaves no hole under a short group', () => {
    const { groups } = packGroups([item('a', 40, 6), item('b', 200, 6), item('c', 40, 6), item('d', 40, 6)], 10)
    expect(groups.map((g) => [g.id, g.start, g.top])).toEqual([['a', 0, 0], ['b', 6, 0], ['c', 0, 50], ['d', 0, 100]])
  })

  it('goes below everything when a fixed width does not fit beside', () => {
    expect(places([item('a', 100, 6), item('b', 50, 8)])).toEqual([['a', 0, 6, 0], ['b', 0, 8, 110]])
  })

  it('takes the full width again once the columns end level', () => {
    expect(places([item('a', 100, 6), item('b', 100, 6), item('c', 50)])).toEqual([
      ['a', 0, 6, 0], ['b', 6, 6, 0], ['c', 0, 12, 110],
    ])
  })

  it('skips a gap too narrow for one button', () => {
    expect(places([item('a', 100, 9), item('b', 50)], 10, 4)).toEqual([['a', 0, 9, 0], ['b', 0, 12, 110]])
  })

  it('widens a group that would be narrower than one button', () => {
    expect(places([item('a', 100, 3), item('b', 50)], 10, 5)).toEqual([['a', 0, 5, 0], ['b', 5, 7, 0]])
  })

  it('stacks everything on a board with room for one column', () => {
    expect(places([item('a', 100, 3), item('b', 50, 6)], 10, 12)).toEqual([['a', 0, 12, 0], ['b', 0, 12, 110]])
  })

  it('never overlaps, whatever the heights', () => {
    const widths = [3, undefined, 6, 4, undefined, 8, 3, 3, undefined, 9, 4]
    const { groups, height } = packGroups(widths.map((w, i) => item(String(i), 20 + ((i * 37) % 90) + 0.3, w)), 8)
    const box = groups.map((g, i) => ({ ...g, bottom: g.top + 20 + ((i * 37) % 90) + 0.3 }))
    for (const a of box) {
      expect(a.start + a.span).toBeLessThanOrEqual(12)
      expect(a.bottom).toBeLessThanOrEqual(height + 0.01)
      for (const b of box) {
        if (a === b) continue
        const apart = a.start + a.span <= b.start || b.start + b.span <= a.start || a.bottom <= b.top || b.bottom <= a.top
        expect(apart).toBe(true)
      }
    }
  })

  it('has no height without groups', () => {
    expect(packGroups([], 10)).toEqual({ groups: [], height: 0 })
  })
})

describe('minimumSpan', () => {
  it('fits one button', () => {
    expect(minimumSpan(1190, 200, 10)).toBe(3)
    expect(minimumSpan(590, 200, 10)).toBe(5)
  })

  it('is the full width when two do not fit side by side', () => {
    expect(minimumSpan(360, 200, 10)).toBe(12)
    expect(minimumSpan(0, 200, 10)).toBe(12)
  })
})

describe('group widths', () => {
  it('accepts whole columns only', () => {
    expect(normalizeGroupWidth(4)).toBe(4)
    for (const bad of [0, 2, 13, 4.5, '4', null, undefined, Number.NaN]) expect(normalizeGroupWidth(bad)).toBeUndefined()
  })

  it('snaps to the nearest step', () => {
    expect(snapGroupWidth(400, 1200, 0)).toBe(4)
    expect(snapGroupWidth(520, 1200, 0)).toBe(6)
    expect(snapGroupWidth(5000, 1200, 0)).toBe(12)
    expect(snapGroupWidth(10, 1200, 0, 5)).toBe(6)
  })

  it('steps with the arrow keys and stops at the ends', () => {
    expect(stepGroupWidth(4, 1)).toBe(6)
    expect(stepGroupWidth(7, -1)).toBe(6)
    expect(stepGroupWidth(12, 1)).toBe(12)
    expect(stepGroupWidth(3, -1)).toBe(3)
  })
})
