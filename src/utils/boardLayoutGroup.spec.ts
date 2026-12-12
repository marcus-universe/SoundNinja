import { describe, expect, it } from 'vitest'
import { moveToGroup } from './boardLayout'

const layout = {
  orphans: ['a', 'b', 'c'],
  groups: [{ id: 'g1', paths: ['d', 'e', 'f'] }, { id: 'g2', paths: ['h'] }],
}

describe('moveToGroup', () => {
  it('makes a new group of one sound and leaves the sounds after it alone', () => {
    const next = moveToGroup(layout, ['e'], { id: 'new', create: true })!
    expect(next.groups).toEqual([
      { id: 'g1', paths: ['d', 'f'] },
      { id: 'new', paths: ['e'] },
      { id: 'g2', paths: ['h'] },
    ])
    expect(next.orphans).toEqual(['a', 'b', 'c'])
  })

  it('puts a new group for loose sounds first of all groups', () => {
    const next = moveToGroup(layout, ['b'], { id: 'new', create: true })!
    expect(next.orphans).toEqual(['a', 'c'])
    expect(next.groups.map((g) => g.id)).toEqual(['new', 'g1', 'g2'])
  })

  it('moves several sounds into an existing group in board order', () => {
    const next = moveToGroup(layout, ['h', 'a', 'd'], { id: 'g1' })!
    expect(next.orphans).toEqual(['b', 'c'])
    expect(next.groups[0]!.paths).toEqual(['e', 'f', 'a', 'd', 'h'])
    expect(next.groups[1]!.paths).toEqual([])
  })

  it('takes sounds out of every group', () => {
    const next = moveToGroup(layout, ['e', 'h'], null)!
    expect(next.orphans).toEqual(['a', 'b', 'c', 'e', 'h'])
    expect(next.groups[0]!.paths).toEqual(['d', 'f'])
  })

  it('refuses unknown sounds and unknown groups and does not change its input', () => {
    expect(moveToGroup(layout, ['zz'], null)).toBeNull()
    expect(moveToGroup(layout, ['a'], { id: 'nope' })).toBeNull()
    expect(moveToGroup(layout, ['a'], { id: 'g1', create: true })).toBeNull()
    expect(layout.groups[0]!.paths).toEqual(['d', 'e', 'f'])
  })
})
