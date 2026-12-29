import { describe, expect, it } from 'vitest'
import { fileType, fileTypesIn, filterBoard, suggest, spokenName } from './boardFilter'
import type { SoundFile, SoundTag } from './db'

function sound(name: string, extra: Partial<SoundFile> = {}): SoundFile {
  return {
    name, path: `/s/${name}.mp3`, id: name, volume: 1, tabs: ['All'], active: false, index: 0, tabIndexes: {}, ...extra,
  }
}

const board = [
  sound('Air Horn'),
  sound('Airplane Landing', { path: '/s/plane.wav', tagIds: ['t1'] }),
  sound('Big Air Horn', { path: '/s/big.WAV', tagIds: ['t2'] }),
  sound('Über Drive', { path: '/s/uber.ogg', tagIds: ['t1', 't2'] }),
  sound('October Rain'),
  sound('A L F'),
  sound('拍手', { path: '/s/clap.ogg' }),
]
const tags: SoundTag[] = [
  { id: 't1', name: 'Airport', color: '#ff0000' },
  { id: 't2', name: 'Loud', color: '#00ff00' },
]
const none = { text: '', tagIds: [], types: [] }
const names = (files: SoundFile[]) => files.map((f) => f.name)

describe('fileType', () => {
  it('reads the ending of the file name', () => {
    expect(fileType('C:\\Sounds\\Horn.MP3')).toBe('mp3')
    expect(fileType('/a.b/horn')).toBe('')
    expect(fileType('/a/.hidden')).toBe('')
  })

  it('counts the types on the board', () => {
    expect(fileTypesIn(board)).toEqual([
      { type: 'mp3', count: 3 }, { type: 'ogg', count: 2 }, { type: 'wav', count: 2 },
    ])
  })
})

describe('filterBoard', () => {
  it('gives the list itself back when nothing is filtered', () => {
    expect(filterBoard(board, none)).toBe(board)
  })

  it('finds words in any order, and letters set apart', () => {
    expect(names(filterBoard(board, { ...none, text: 'horn air' }))).toEqual(['Air Horn', 'Big Air Horn'])
    expect(names(filterBoard(board, { ...none, text: 'airhorn' }))).toEqual(['Air Horn', 'Big Air Horn'])
    expect(names(filterBoard(board, { ...none, text: 'alf' }))).toEqual(['A L F'])
  })

  it('treats letters outside a to z as letters', () => {
    // The umlaut used to be dropped, which made this "ber" and found October.
    expect(names(filterBoard(board, { ...none, text: 'über' }))).toEqual(['Über Drive'])
    expect(names(filterBoard(board, { ...none, text: '拍' }))).toEqual(['拍手'])
  })

  it('joins tags and types with "or" and the parts with "and"', () => {
    expect(names(filterBoard(board, { ...none, tagIds: ['t1', 't2'] }))).toEqual(['Airplane Landing', 'Big Air Horn', 'Über Drive'])
    expect(names(filterBoard(board, { ...none, types: ['wav'] }))).toEqual(['Airplane Landing', 'Big Air Horn'])
    expect(names(filterBoard(board, { text: 'air', tagIds: ['t2'], types: ['wav', 'ogg'] }))).toEqual(['Big Air Horn'])
  })
})

describe('suggest', () => {
  const rows = (text: string, extra = {}) =>
    suggest(board, tags, { ...none, text, ...extra }).map((s) => `${s.kind}:${s.label}`)

  it('has nothing to say about an empty field', () => {
    expect(rows('  ')).toEqual([])
  })

  it('completes words, then names that start with the query, then the rest, then tags', () => {
    expect(rows('ho')).toEqual(['word:Horn', 'sound:Air Horn', 'sound:Big Air Horn'])
    expect(rows('air')).toEqual(['sound:Air Horn', 'sound:Airplane Landing', 'sound:Big Air Horn', 'tag:Airport'])
  })

  it('keeps the words typed before the one being completed', () => {
    expect(suggest(board, tags, { ...none, text: 'air ho' })[0]).toEqual({ kind: 'word', value: 'air Horn', label: 'air Horn' })
  })

  it('offers file types, with or without the dot, but no filter that is on', () => {
    expect(rows('og')).toEqual(['type:OGG'])
    expect(rows('.wa')).toEqual(['type:WAV'])
    expect(rows('og', { types: ['ogg'] })).toEqual([])
    expect(rows('airp', { tagIds: ['t1'] })).toEqual(['sound:Airplane Landing'])
  })

  it('does not suggest what is typed already, and nothing twice', () => {
    expect(suggest([sound('Boom'), sound('boom', { path: '/x/boom.wav' })], [], { ...none, text: 'boom' })).toEqual([])
  })

  it('stays within the limit', () => {
    const many = Array.from({ length: 50 }, (_, i) => sound(`Hit${i}`))
    expect(suggest(many, [], { ...none, text: 'hit' }, 6)).toHaveLength(6)
  })
})

describe('spokenName', () => {
  const names = ['Sad Trombone', 'Air Horn', 'Vibing Cat', '拍手']

  it('repairs a word that was misheard by a letter or two', () => {
    expect(spokenName('Sad Drombone', names)).toBe('Sad Trombone')
    expect(spokenName('vibin cat', names)).toBe('Vibing Cat')
  })

  it('leaves a text alone that finds something, or that is like no name', () => {
    expect(spokenName('horn', names)).toBe('horn')
    expect(spokenName('air horn', names)).toBe('air horn')
    expect(spokenName('thunder', names)).toBe('thunder')
    expect(spokenName('拍手', names)).toBe('拍手')
    expect(spokenName('', names)).toBe('')
    expect(spokenName('horn', [])).toBe('horn')
  })
})
