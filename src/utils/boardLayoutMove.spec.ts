import { describe, expect, it } from 'vitest'
import { moveInLayout } from './boardLayout'

const layout = { orphans: ['a', 'b', 'c'], groups: [{ id: 'g', paths: ['d', 'e'] }] }

describe('moveInLayout', () => {
  it('moves a sound one place on', () => {
    expect(moveInLayout(layout, 'a', 'b', true)?.orphans).toEqual(['b', 'a', 'c'])
  })

  it('moves a sound one place back', () => {
    expect(moveInLayout(layout, 'c', 'b', false)?.orphans).toEqual(['a', 'c', 'b'])
  })

  it('moves a sound into a group', () => {
    const next = moveInLayout(layout, 'b', 'd', false)!
    expect(next.orphans).toEqual(['a', 'c'])
    expect(next.groups[0]!.paths).toEqual(['b', 'd', 'e'])
  })

  it('leaves the layout it was given alone', () => {
    moveInLayout(layout, 'a', 'e', true)
    expect(layout).toEqual({ orphans: ['a', 'b', 'c'], groups: [{ id: 'g', paths: ['d', 'e'] }] })
  })

  it('refuses sounds that are not there', () => {
    expect(moveInLayout(layout, 'x', 'a', true)).toBeNull()
    expect(moveInLayout(layout, 'a', 'a', true)).toBeNull()
  })
})
