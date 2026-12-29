import { describe, expect, it } from 'vitest'
import {
  createRepeater,
  createTwinFilter,
  cycleIndex,
  inColumnsOf,
  nextInDirection,
  nextInSections,
  stickDirection,
  stickyColumn,
  wrapIndex,
  type NavBox,
} from './focusNav'

/** A button `w` wide and 40 high at column `x`, row `y`. */
const box = (x: number, y: number, w = 100): NavBox => ({ left: x, top: y, right: x + w, bottom: y + 40 })

// Three rows: four buttons, two, four.
const grid = [
  box(0, 0), box(110, 0), box(220, 0), box(330, 0),
  box(0, 50), box(110, 50),
  box(0, 100), box(110, 100), box(220, 100), box(330, 100),
]

describe('nextInSections', () => {
  // Two groups side by side, one under each:
  //   A: header, two rows     B: header, one row
  //   C: header               D: header (starts higher than C)
  const boxes = [
    box(0, 0, 200), box(0, 50), box(110, 50), box(0, 110),
    box(300, 0, 200), box(300, 60),
    box(0, 200, 200),
    box(300, 130, 200),
  ]
  const sectionOf = [0, 0, 0, 0, 1, 1, 2, 3]
  const sections: NavBox[] = [
    { left: 0, top: 0, right: 210, bottom: 160 },
    { left: 300, top: 0, right: 510, bottom: 110 },
    { left: 0, top: 190, right: 210, bottom: 250 },
    { left: 300, top: 120, right: 510, bottom: 180 },
  ]
  const go = (at: number, dir: 'up' | 'down' | 'left' | 'right', column?: number) =>
    nextInSections(boxes[at]!, sectionOf[at]!, boxes, sectionOf, sections, dir, column)

  it('stays in the group while it has rows that way', () => {
    // B's row at y=60 is not nearer than A's own at y=50/110.
    expect(go(1, 'down')).toBe(3)
    expect(go(2, 'down')).toBe(3)
    expect(go(1, 'up')).toBe(0)
  })

  it('goes on to the group below in the same column', () => {
    expect(go(3, 'down')).toBe(6)
    expect(go(5, 'down')).toBe(7)
  })

  it('goes back up to the last row of the group above', () => {
    expect(go(6, 'up')).toBe(3)
    expect(go(7, 'up')).toBe(5)
  })

  it('crosses to the neighbour sideways', () => {
    expect(go(2, 'right')).toBe(5)
  })

  it('finds nothing above the first row', () => {
    expect(go(0, 'up')).toBe(-1)
  })
})

describe('nextInDirection', () => {
  it('moves along a row', () => {
    expect(nextInDirection(grid[0]!, grid, 'right')).toBe(1)
    expect(nextInDirection(grid[2]!, grid, 'left')).toBe(1)
  })

  it('finds nothing past the end of a row', () => {
    expect(nextInDirection(grid[3]!, grid, 'right')).toBe(-1)
    expect(nextInDirection(grid[0]!, grid, 'left')).toBe(-1)
  })

  it('goes to the row below, not to a tall box beside the last row', () => {
    const last = { left: 100, top: 200, right: 300, bottom: 260 }
    const tallSide = { left: 0, top: 230, right: 60, bottom: 300 }
    const below = { left: 500, top: 700, right: 560, bottom: 740 }
    expect(nextInDirection(last, [last, tallSide, below], 'down')).toBe(2)
    expect(nextInDirection(last, [last, tallSide], 'down')).toBe(1)
  })

  it('takes a row that touches the one above', () => {
    const top = { left: 0, top: 0, right: 100, bottom: 50 }
    const touching = { left: 0, top: 50, right: 100, bottom: 100 }
    const far = { left: 0, top: 400, right: 100, bottom: 450 }
    expect(nextInDirection(top, [top, far, touching], 'down')).toBe(2)
  })

  it('moves to the button straight below', () => {
    expect(nextInDirection(grid[1]!, grid, 'down')).toBe(5)
    expect(nextInDirection(grid[5]!, grid, 'down')).toBe(7)
  })

  it('takes the closest button of a shorter row below', () => {
    expect(nextInDirection(grid[3]!, grid, 'down')).toBe(5)
  })

  it('prefers the same row over a nearer button off to the side', () => {
    // A small button just right but below the row, and one far right in it.
    const boxes = [box(0, 0), { left: 105, top: 45, right: 125, bottom: 85 }, box(400, 0)]
    expect(nextInDirection(boxes[0]!, boxes, 'right')).toBe(2)
  })

  it('takes the nearest button off the row when none is in it', () => {
    const boxes = [box(0, 0), { left: 105, top: 45, right: 125, bottom: 85 }, box(400, 200)]
    expect(nextInDirection(boxes[0]!, boxes, 'right')).toBe(1)
  })

  it('does not take a button that only sticks out a little', () => {
    const wide = box(0, 0, 300)
    const beside = box(250, 50, 100)
    const under = box(0, 50, 100)
    expect(nextInDirection(wide, [beside, under], 'right')).toBe(0)
    expect(nextInDirection(under, [wide], 'right')).toBe(-1)
  })

  it('keeps the column through a short row', () => {
    // Down from the fourth button lands on the short row; down again with the
    // column kept goes back under the fourth, not under the second.
    const column = stickyColumn(grid[3]!, 'down', null)!
    expect(nextInDirection(grid[3]!, grid, 'down', column)).toBe(5)
    const next = stickyColumn(grid[5]!, 'down', column)!
    expect(next).toBe(column)
    expect(nextInDirection(grid[5]!, grid, 'down', next)).toBe(9)
  })
})

describe('stickyColumn', () => {
  it('starts a new column after a move to the side', () => {
    expect(stickyColumn(grid[0]!, 'left', 380)).toBeNull()
    expect(stickyColumn(grid[0]!, 'down', null)).toBe(50)
  })
})

describe('wrapIndex', () => {
  it('goes on to the next row at the end of one', () => {
    expect(wrapIndex(10, 3, 'right')).toBe(4)
    expect(wrapIndex(10, 4, 'left')).toBe(3)
  })

  it('stops at the ends of the list', () => {
    expect(wrapIndex(10, 9, 'right')).toBe(-1)
    expect(wrapIndex(10, 0, 'left')).toBe(-1)
    expect(wrapIndex(10, 2, 'down')).toBe(-1)
  })
})

describe('inColumnsOf', () => {
  it('leads from the board to the tabs over it, not to a navbar icon beside it', () => {
    const board: NavBox = { left: 80, top: 120, right: 1200, bottom: 700 }
    const group = box(90, 125, 700)
    const search: NavBox = { left: 10, top: 70, right: 60, bottom: 122 }
    const tab: NavBox = { left: 85, top: 72, right: 160, bottom: 113 }
    const boxes = [search, tab]
    expect(nextInDirection(group, boxes, 'up')).toBe(0)
    expect(inColumnsOf(board, boxes)).toEqual([1])
  })
})

describe('cycleIndex', () => {
  it('goes round', () => {
    expect(cycleIndex(3, 2, false)).toBe(0)
    expect(cycleIndex(3, 0, true)).toBe(2)
    expect(cycleIndex(3, -1, false)).toBe(0)
    expect(cycleIndex(0, 0, false)).toBe(-1)
  })
})

describe('stickDirection', () => {
  it('ignores a stick in its dead zone', () => {
    expect(stickDirection(0.2, -0.3)).toBeNull()
  })

  it('follows the stronger axis', () => {
    expect(stickDirection(0.9, 0.3)).toBe('right')
    expect(stickDirection(-0.2, -0.8)).toBe('up')
  })
})

describe('createRepeater', () => {
  it('fires on the press, then repeats after a delay', () => {
    const r = createRepeater(400, 100)
    expect(r.tick(true, 0)).toBe(true)
    expect(r.tick(true, 200)).toBe(false)
    expect(r.tick(true, 400)).toBe(true)
    expect(r.tick(true, 450)).toBe(false)
    expect(r.tick(true, 500)).toBe(true)
    expect(r.tick(false, 510)).toBe(false)
    expect(r.tick(true, 520)).toBe(true)
  })
})

describe('createTwinFilter', () => {
  it('drops the arrow key Steam sends along with the D-pad', () => {
    const f = createTwinFilter(90)
    expect(f.accept('down', 'pad', 0)).toBe(true)
    expect(f.accept('down', 'key', 20)).toBe(false)
  })

  it('keeps repeats from one source and later presses', () => {
    const f = createTwinFilter(90)
    expect(f.accept('down', 'key', 0)).toBe(true)
    expect(f.accept('down', 'key', 30)).toBe(true)
    expect(f.accept('down', 'pad', 200)).toBe(true)
    expect(f.accept('up', 'key', 210)).toBe(true)
  })
})
