import { describe, expect, it, vi } from 'vitest'
import type { ProjectConfig, SoundFile } from '~/utils/db'
import { remoteBoard } from '~/utils/remote'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

function sound(id: string, extra: Partial<SoundFile> = {}): SoundFile {
  return { id, name: id, path: `sounds/${id}.mp3`, tabs: ['All', 'Show'], active: false, ...extra } as SoundFile
}

function config(extra: Partial<ProjectConfig>): ProjectConfig {
  return { settings: {}, tabList: [], files: [], separators: [], tags: [], ...extra } as ProjectConfig
}

describe('remoteBoard', () => {
  it('is empty without a project', () => {
    expect(remoteBoard(null)).toEqual({ sounds: [], playing: [], tabs: [] })
  })

  it('hands out ids, names and what plays, but no file path', () => {
    const board = remoteBoard(config({ files: [sound('a', { active: true }), sound('b')] }))
    expect(board.playing).toEqual(['a'])
    expect(JSON.stringify(board)).not.toContain('sounds/')
  })

  it('gives colors as #rrggbb and leaves out what is not set', () => {
    const board = remoteBoard(config({
      files: [
        sound('json', { color: '{"bg":"#F80","text":"#11223380","bgHover":"#fff"}' }),
        sound('legacy', { color: '#29d4ff' }),
        sound('clear', { color: '{"bg":"#00000000"}' }),
        sound('none', { color: '' }),
      ],
    }))
    expect(board.sounds.map((s) => s.color)).toEqual([
      { bg: '#ff8800', text: '#112233' },
      { border: '#29d4ff' },
      undefined,
      undefined,
    ])
  })

  it('lists tabs in order with their groups and sounds in board order', () => {
    const board = remoteBoard(config({
      tabList: [{ name: 'Show', color: '#ff0000' }, { name: 'Empty', color: '' }] as ProjectConfig['tabList'],
      files: [
        sound('late', { tabIndexes: { Show: 5 } }),
        sound('first', { tabIndexes: { Show: 0 } }),
        sound('early', { tabIndexes: { Show: 3 } }),
      ],
      separators: [{ id: 'g', tab: 'Show', position: 2, name: 'Intro', borderColor: '#00ff00' }],
    }))
    expect(board.tabs[0]).toMatchObject({ name: 'All', groups: [] })
    expect(board.tabs[0]!.sounds).toHaveLength(3)
    expect(board.tabs.slice(1)).toEqual([
      {
        name: 'Show',
        color: { border: '#ff0000' },
        sounds: ['first'],
        groups: [{ name: 'Intro', color: { border: '#00ff00' }, sounds: ['early', 'late'] }],
      },
      { name: 'Empty', color: undefined, sounds: [], groups: [] },
    ])
  })
})
