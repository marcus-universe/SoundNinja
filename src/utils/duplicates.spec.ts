import { describe, expect, it } from 'vitest'
import { emptyConfig, type ProjectConfig, type SoundFile } from './db'
import { captureBoardLayout, normalizeBoardIndexes } from './boardLayout'
import { duplicateGroups, mergeDuplicates, sizeText } from './duplicates'

function sound(id: string, extra: Partial<SoundFile> = {}): SoundFile {
  return { name: id, path: `/s/${id}.mp3`, id, volume: 1, tabs: ['All'], active: false, index: 0, tabIndexes: {}, ...extra }
}
function board(files: SoundFile[]): ProjectConfig {
  const config = emptyConfig()
  files.forEach((f, i) => { f.index = i; for (const tab of f.tabs) f.tabIndexes![tab] ??= i })
  config.files = files
  config.tabList = [{ name: 'Memes' }, { name: 'Stream' }]
  return config
}
const found = (...ids: string[]) => ({ size: 10, wasted: 10 * (ids.length - 1), paths: ids.map((id) => `/s/${id}.mp3`) })

describe('duplicateGroups', () => {
  it('proposes the button with the most work in it', () => {
    const files = [sound('plain'), sound('nice', { gifId: 'g', tabs: ['All', 'Memes'] }), sound('other')]
    const [group] = duplicateGroups(files, [found('plain', 'nice', 'gone')])
    expect(group).toMatchObject({ keep: '/s/nice.mp3', merge: true })
    expect(group!.sounds.map((s) => s.id)).toEqual(['plain', 'nice'])
    expect(duplicateGroups(files, [found('plain', 'gone')])).toEqual([])
    // A draw goes to the first.
    expect(duplicateGroups(files, [found('plain', 'other')])[0]!.keep).toBe('/s/plain.mp3')
  })
})

describe('mergeDuplicates', () => {
  it('leaves one sound that is everywhere the others were', () => {
    const config = board([
      sound('a', { tabs: ['All', 'Memes'], tagIds: ['t1'] }),
      sound('x', { tabs: ['All', 'Stream'] }),
      sound('b', { tabs: ['All', 'Stream'], tagIds: ['t2'], gifId: 'g' }),
      sound('y', { tabs: ['All', 'Stream'] }),
    ])
    const groups = duplicateGroups(config.files, [found('a', 'b')])
    groups[0]!.keep = '/s/a.mp3'
    expect(mergeDuplicates(config, groups)).toBe(1)
    normalizeBoardIndexes(config)
    expect(config.files.map((f) => f.id)).toEqual(['a', 'x', 'y'])
    expect(config.files[0]).toMatchObject({ tabs: ['All', 'Memes', 'Stream'], tagIds: ['t1', 't2'], gifId: 'g' })
    // In the tab of the other one it takes that one's place.
    expect(captureBoardLayout(config, 'Stream').orphans).toEqual(['/s/x.mp3', '/s/a.mp3', '/s/y.mp3'])
    expect(captureBoardLayout(config, 'All').orphans).toEqual(['/s/a.mp3', '/s/x.mp3', '/s/y.mp3'])
  })

  it('hands the shortcuts over', () => {
    const config = board([sound('a'), sound('b'), sound('c')])
    config.settings.soundHotkeys = [{ id: '1', soundId: 'b', combo: 'F1' }, { id: '2', soundId: 'x', combo: 'F2' }]
    const key = (soundId: string, number: number) => ({ soundId, kind: 'note' as const, channel: 1, number })
    config.settings.soundMidi = [key('b', 1), key('c', 2)]
    mergeDuplicates(config, duplicateGroups(config.files, [found('a', 'b', 'c')]))
    expect(config.settings.soundHotkeys.map((h) => h.soundId)).toEqual(['a', 'x'])
    expect(config.settings.soundMidi).toEqual([key('a', 1)])
  })

  it('leaves groups alone that were not chosen', () => {
    const config = board([sound('a'), sound('b')])
    const groups = duplicateGroups(config.files, [found('a', 'b')])
    groups[0]!.merge = false
    expect(mergeDuplicates(config, groups)).toBe(0)
    expect(config.files).toHaveLength(2)
  })
})

it('writes sizes for people', () => {
  expect(sizeText(230 * 1024, 'en')).toBe('230 KB')
  expect(sizeText(1.44 * 1024 * 1024, 'en')).toBe('1.4 MB')
  expect(sizeText(0, 'en')).toBe('0 KB')
})
