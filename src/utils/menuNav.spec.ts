import { describe, expect, it } from 'vitest'
import { step, typeahead } from './menuNav'

describe('step', () => {
  it('moves one entry on and wraps at both ends', () => {
    expect(step(3, 0, 1)).toBe(1)
    expect(step(3, 2, 1)).toBe(0)
    expect(step(3, 0, -1)).toBe(2)
  })

  it('enters the list at the first entry going down and at the last going up', () => {
    expect(step(4, -1, 1)).toBe(0)
    expect(step(4, -1, -1)).toBe(3)
  })

  it('has nowhere to go in an empty list', () => {
    expect(step(0, -1, 1)).toBe(-1)
  })
})

describe('typeahead', () => {
  const labels = ['Rename', 'Remove', 'Move to tab', ' Tags', 'Add group']

  it('finds the next entry that starts with the letter, whatever its case', () => {
    expect(typeahead(labels, -1, 'm')).toBe(2)
    expect(typeahead(labels, -1, 'T')).toBe(3)
  })

  it('walks the entries under one letter when it is typed again', () => {
    expect(typeahead(labels, 0, 'r')).toBe(1)
    expect(typeahead(labels, 1, 'rr')).toBe(0)
  })

  it('keeps the current entry while the typed start still matches it', () => {
    expect(typeahead(labels, 0, 're')).toBe(0)
    expect(typeahead(labels, 0, 'rem')).toBe(1)
  })

  it('finds nothing for a start no entry has', () => {
    expect(typeahead(labels, 0, 'x')).toBe(-1)
    expect(typeahead([], -1, 'a')).toBe(-1)
  })
})
