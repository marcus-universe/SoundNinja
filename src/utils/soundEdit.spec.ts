import { emit } from '@tauri-apps/api/event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { openSecondaryWindow } from '~/utils/secondaryWindows'
import { answerSoundEdits, editSound, soundTooLong, versionName, type SoundEdit } from '~/utils/soundEdit'
import type { Listen } from '~/utils/tauriEvents'

vi.mock('@tauri-apps/api/event', () => ({ emit: vi.fn(async () => {}) }))
vi.mock('~/utils/secondaryWindows', () => ({ openSecondaryWindow: vi.fn(async () => {}), RECORD_EDITOR: {} }))

const handlers = new Map<string, (e: { payload: unknown }) => void>()
answerSoundEdits((async (event: string, handler: (e: { payload: unknown }) => void) => {
  handlers.set(event, handler)
  return () => {}
}) as unknown as Listen)
const hear = (event: string, payload?: unknown) => handlers.get(event)!({ payload })
const sent = () => vi.mocked(emit).mock.calls.filter(([event]) => event === 'record_edit').map(([, sound]) => sound as SoundEdit)

const boom = { soundId: 'a', session: 1, name: 'Boom', path: '/a.mp3' }

beforeEach(() => {
  for (const sound of sent()) hear('record_edit_taken', sound.request)
  vi.mocked(emit).mockClear()
})

describe('handing a sound to the Record Editor', () => {
  it('sends it to an open editor, and again to one that has just started', async () => {
    await editSound(boom)
    expect(sent()).toEqual([expect.objectContaining(boom)])
    hear('record_request_edit')
    expect(sent()).toHaveLength(2)
    expect(sent()[1]).toEqual(sent()[0])
  })

  it('forgets it once the editor has it, so that a later window opens empty', async () => {
    await editSound(boom)
    hear('record_edit_taken', sent()[0]!.request)
    hear('record_request_edit')
    expect(sent()).toHaveLength(1)
  })

  it('keeps the second of two sounds when only the first has arrived', async () => {
    await editSound(boom)
    await editSound({ ...boom, soundId: 'b' })
    hear('record_edit_taken', sent()[0]!.request)
    hear('record_request_edit')
    expect(sent().at(-1)!.soundId).toBe('b')
  })

  it('forgets a sound whose window did not open', async () => {
    vi.mocked(openSecondaryWindow).mockRejectedValueOnce(new Error('no window'))
    await expect(editSound(boom)).rejects.toThrow('no window')
    hear('record_request_edit')
    expect(sent()).toEqual([])
  })
})

describe('versions of a sound', () => {
  it('are WAV files with a name no other version has', () => {
    expect(versionName('Boom.mp3', new Set(['boom.mp3']))).toBe('Boom.wav')
    expect(versionName('Boom.wav', new Set(['boom.wav']))).toBe('Boom (2).wav')
    expect(versionName('Boom (2).wav', new Set(['boom.wav', 'boom (2).wav']))).toBe('Boom (3).wav')
    expect(versionName('v1.2 (live).ogg', new Set())).toBe('v1.2 (live).wav')
  })
})

describe('a sound that is too long', () => {
  it('is told from other errors', () => {
    expect(soundTooLong('SOUND_TOO_LONG:10:20')).toEqual({ free: 10, needed: 20 })
    expect(soundTooLong('Decoded zero samples')).toBeNull()
  })
})
