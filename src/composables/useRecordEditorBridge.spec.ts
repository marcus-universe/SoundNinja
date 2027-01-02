import { invoke } from '@tauri-apps/api/core'
import { emit } from '@tauri-apps/api/event'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useRecordEditorBridge } from './useRecordEditorBridge'
import { useProjectStore } from '~/stores/project'
import { requestStop } from '~/utils/boardCommands'
import type { SoundFile } from '~/utils/db'
import type { SoundReplaced } from '~/utils/soundEdit'
import type { Listen } from '~/utils/tauriEvents'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), convertFileSrc: (p: string) => p }))
vi.mock('@tauri-apps/api/event', () => ({ emit: vi.fn(async () => {}) }))
vi.mock('~/utils/boardCommands', () => ({ requestStop: vi.fn() }))

vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))

const handlers = new Map<string, (e: { payload: unknown }) => unknown>()
const listen = (async (event: string, handler: (e: { payload: unknown }) => unknown) => {
  handlers.set(event, handler)
  return () => {}
}) as unknown as Listen

const files = new Set<string>()
const sound = (id: string, path: string): SoundFile => ({
  id, path, name: id, volume: 0.5, tabs: ['All'], active: false, index: 0, tabIndexes: {}, color: '#123456', durationSecs: 9, fileSize: 99,
})

beforeEach(() => {
  setActivePinia(createPinia())
  files.clear()
  for (const path of ['/m/boom.mp3', '/tmp/clip_1.wav']) files.add(path)
  vi.mocked(emit).mockClear()
  vi.mocked(requestStop).mockClear()
  vi.mocked(invoke).mockReset().mockImplementation(async (cmd, args) => {
    const { path, dst, soundPath, paths } = (args ?? {}) as Record<string, string> & { paths?: string[] }
    if (cmd === 'path_exists_abs') return files.has(path!)
    if (cmd === 'copy_file_to_abs') files.add(dst!)
    if (cmd === 'delete_file_abs') files.delete(path!)
    if (cmd === 'get_sound_duration') return soundPath!.endsWith('.wav') ? 2 : 9
    if (cmd === 'get_sound_file_meta') return (paths as unknown as string[]).map((p) => ({ path: p, size: 20, mtime: 1 }))
    return null
  })
  useRecordEditorBridge().listenToRecordEditor(listen)
  useProjectStore().configFile.files = [sound('boom', '/m/boom.mp3')]
})

async function replace(soundId = 'boom', session = useProjectStore()._sessionId): Promise<SoundReplaced> {
  await handlers.get('record_replace')!({ payload: { soundId, session, path: '/tmp/clip_1.wav' } })
  return vi.mocked(emit).mock.calls.findLast(([event]) => event === 'record_replaced')![1] as SoundReplaced
}

describe('a new version of a sound from the Record Editor', () => {
  it('goes on its button, which stays as it is otherwise', async () => {
    const store = useProjectStore()
    expect(await replace()).toEqual({ name: 'boom' })
    const now = store.configFile.files[0]!
    expect(now).toMatchObject({ id: 'boom', path: '/m/boom.wav', volume: 0.5, color: '#123456' })
    expect(requestStop).toHaveBeenCalledWith('boom')
    // The old file is not the project's to take away.
    expect(files.has('/m/boom.mp3')).toBe(true)
    await vi.waitFor(() => expect(store.configFile.files[0]).toMatchObject({ durationSecs: 2, fileSize: 20 }))

    store.undo()
    expect(store.configFile.files[0]!.path).toBe('/m/boom.mp3')
  })

  it('never takes the file name of a version an undo can bring back', async () => {
    await replace()
    await replace()
    await replace()
    expect(useProjectStore().configFile.files[0]!.path).toBe('/m/boom (3).wav')
    useProjectStore().undo()
    expect(useProjectStore().configFile.files[0]!.path).toBe('/m/boom (2).wav')
  })

  it('writes nothing for a sound that is gone or of another project', async () => {
    const before = [...files]
    expect(await replace('other')).toMatchObject({ gone: true })
    expect(await replace('boom', 999)).toMatchObject({ gone: true })
    expect([...files]).toEqual(before)
    expect(useProjectStore().configFile.files[0]!.path).toBe('/m/boom.mp3')
  })

  it('says so when the file cannot be written', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const before = vi.mocked(invoke).getMockImplementation()!
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd === 'copy_file_to_abs') throw 'disk full'
      return before(cmd, args)
    })
    expect(await replace()).toMatchObject({ error: 'disk full' })
    expect(useProjectStore().configFile.files[0]!.path).toBe('/m/boom.mp3')
    quiet.mockRestore()
  })
})
