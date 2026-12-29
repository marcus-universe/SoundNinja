import { beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { formatBytes } from '~/utils/formatBytes'
import { freeFolder, suggestFolder } from '~/utils/projectFolder'
import { savedFolderPath } from '~/utils/projects'

const there = (...paths: string[]) => vi.mocked(invoke).mockImplementation(async (_cmd, args) =>
  paths.includes((args as unknown as { path: string }).path))

beforeEach(() => { there() })

describe('the folder suggested for an old project', () => {
  it('goes next to a single file, under its name', async () => {
    expect(await suggestFolder('/home/me/Party.sninja')).toEqual({ dir: '/home/me', name: 'Party' })
    expect(await suggestFolder('C:\\Boards\\Old.db')).toEqual({ dir: 'C:\\Boards', name: 'Old' })
  })

  it('goes beside the folder a project has already, never into it', async () => {
    there('/p/Default', '/p/Default 2')
    expect(await suggestFolder('/p/Default/project.sninja')).toEqual({ dir: '/p', name: 'Default 3' })
  })

  it('counts on while a name is taken', async () => {
    there('/p/A')
    expect(await freeFolder('/p', 'A')).toBe('/p/A 2')
    expect(await freeFolder('/p', 'B')).toBe('/p/B')
  })
})

describe('the name typed for Save As', () => {
  it('is that of a folder, whatever ending it was given', () => {
    expect(savedFolderPath('/p/Board')).toBe('/p/Board')
    expect(savedFolderPath('/p/Board.sninja')).toBe('/p/Board')
    expect(savedFolderPath('C:\\p\\Board.db')).toBe('C:\\p\\Board')
    expect(savedFolderPath('/p/v1.2')).toBe('/p/v1.2')
  })
})

describe('sizes', () => {
  it('are shown in the unit a person would use', () => {
    expect(formatBytes(0, 'en')).toBe('0 kB')
    expect(formatBytes(820_000_000, 'en')).toBe('820 MB')
    expect(formatBytes(1_400_000_000, 'en')).toBe('1.4 GB')
  })
})
