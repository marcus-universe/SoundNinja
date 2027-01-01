import { beforeEach, describe, expect, it, vi } from 'vitest'

const there = new Set<string>()
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (_command: string, { path }: { path: string }) => there.has(path),
}))

import { freePath, splitPath, wavFileName } from './clipFiles'

beforeEach(() => there.clear())

describe('wavFileName', () => {
  it('leaves out what a file name cannot have', () => {
    expect(wavFileName(' AC/DC: "Intro"? ')).toBe('AC_DC_ _Intro__.wav')
  })

  it('has one ending and is never empty', () => {
    expect(wavFileName('Horn.WAV')).toBe('Horn.WAV')
    expect(wavFileName('  ')).toBe('recording.wav')
  })
})

describe('splitPath', () => {
  it('takes paths of both kinds apart', () => {
    expect(splitPath('/home/me/a.wav')).toEqual({ folder: '/home/me/', file: 'a.wav' })
    expect(splitPath('C:\\Sounds\\a.wav')).toEqual({ folder: 'C:\\Sounds\\', file: 'a.wav' })
    expect(splitPath('a.wav')).toEqual({ folder: '', file: 'a.wav' })
  })
})

describe('freePath', () => {
  it('goes around files that are there and names already given out', async () => {
    there.add('/out/Horn.wav')
    const taken = new Set<string>()
    expect(await freePath('/out/', 'Horn.wav', taken)).toBe('/out/Horn_2.wav')
    expect(await freePath('/out', 'Horn.wav', taken)).toBe('/out/Horn_3.wav')
  })

  it('keeps to the separator of the folder', async () => {
    expect(await freePath('C:\\Sounds', 'Horn.wav')).toBe('C:\\Sounds\\Horn.wav')
  })
})
