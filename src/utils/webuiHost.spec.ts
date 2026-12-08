/**
 * What the desktop does with a command a browser on the network sent. The
 * server has checked it already; the desktop checks again, because this is
 * where the file would be opened.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => {
  type Handler = (event: { payload: unknown }) => void
  return {
    handlers: new Map<string, Handler>(),
    invoke: vi.fn(async (_cmd: string, _args?: unknown): Promise<unknown> => null),
    json: {
      currentProjectPath: 'C:/board/project.sninja',
      configFile: { files: [{ path: 'D:/sounds/airhorn.wav' }, { path: 'D:/sounds/rimshot.wav' }] },
      $subscribe: () => () => {},
    },
    settings: {
      webuiEnabled: false,
      themesPath: 'C:/Users/me/SoundNinja/themes',
      fontsPath: 'C:/Users/me/SoundNinja/themes/fonts',
      $subscribe: () => () => {},
    },
  }
})

vi.mock('@tauri-apps/api/core', () => ({ invoke: fake.invoke }))
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (name: string, handler: (event: { payload: unknown }) => void) => {
    fake.handlers.set(name, handler)
    return () => {}
  }),
}))
vi.mock('~/stores/appSettings', () => ({ useAppSettingsStore: () => fake.settings }))
vi.mock('~/stores/jsonHandeling', () => ({ useJsonHandelingStore: () => fake.json }))
vi.mock('~/utils/runtime', () => ({ isRemote: false }))

import { startWebuiHost } from './webuiHost'

const REFUSED = 'Path is not available to remote'
let nextId = 1

/** Sends one command the way the server hands it on, and returns the answer. */
async function ask(cmd: string, args: Record<string, unknown>) {
  const id = nextId++
  // Only what this command leads to is looked at below.
  fake.invoke.mockClear()
  fake.handlers.get('webui_in')!({ payload: { type: 'rpc', id, cmd, args } })
  const replied = () => fake.invoke.mock.calls.find(
    ([name, sent]) => name === 'webui_reply' && (sent as { id: number }).id === id,
  )
  await vi.waitFor(() => expect(replied()).toBeTruthy())
  const ran = fake.invoke.mock.calls.some(([name]) => name === cmd)
  return { ran, error: (replied()![1] as { error: string | null }).error }
}

beforeEach(() => {
  fake.invoke.mockClear()
  fake.handlers.clear()
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() })
  startWebuiHost()
})

describe('commands from a browser that name a file', () => {
  it('plays and measures the sounds of the board', async () => {
    expect(await ask('play_sound', { soundPath: 'D:/sounds/airhorn.wav' })).toEqual({ ran: true, error: null })
    expect(await ask('get_sound_duration', { soundPath: 'D:/sounds/rimshot.wav' })).toEqual({ ran: true, error: null })
    expect(await ask('get_file_waveform', { path: 'D:/sounds/airhorn.wav', buckets: 64 })).toEqual({ ran: true, error: null })
  })

  it('opens no file that is not a sound of the board', async () => {
    const foreign = ['\\\\evil-host\\share\\x.wav', 'D:/sounds/other.wav', 'D:/sounds/AIRHORN.wav', '']
    for (const path of foreign) {
      expect(await ask('play_sound', { soundPath: path }), path).toEqual({ ran: false, error: REFUSED })
      expect(await ask('get_file_waveform_peaks', { path }), path).toEqual({ ran: false, error: REFUSED })
      expect(await ask('is_sound_pumping', { path }), path).toEqual({ ran: false, error: REFUSED })
    }
    // The path in the wrong argument, or none at all.
    expect(await ask('play_sound', { path: 'D:/sounds/airhorn.wav' })).toEqual({ ran: false, error: REFUSED })
    expect(await ask('get_sound_duration', {})).toEqual({ ran: false, error: REFUSED })
  })

  it('reads and lists inside the themes folder only', async () => {
    const themes = fake.settings.themesPath
    expect((await ask('read_text_file_abs', { path: `${themes}/dark/theme.json` })).ran).toBe(true)
    expect((await ask('list_dir_files_abs', { dir: `${themes}/fonts` })).ran).toBe(true)
    expect(await ask('read_text_file_abs', { path: `${themes}/../secret.txt` })).toEqual({ ran: false, error: REFUSED })
    expect(await ask('read_file_base64_abs', { path: 'C:/Users/me/secret.txt' })).toEqual({ ran: false, error: REFUSED })
    expect(await ask('list_dir_files_abs', { dir: 'C:/Users/me' })).toEqual({ ran: false, error: REFUSED })
  })

  it('stops whatever plays, also a sound that left the board', async () => {
    const gone = 'D:/sounds/removed.wav'
    expect(await ask('play_sound', { soundPath: gone, active: true })).toEqual({ ran: true, error: null })
    expect(await ask('play_sound', { soundPath: gone, active: false })).toEqual({ ran: false, error: REFUSED })
    expect(await ask('play_sound', { soundPath: gone, active: 'true' })).toEqual({ ran: false, error: REFUSED })
    expect(await ask('get_file_waveform', { path: gone, active: true })).toEqual({ ran: false, error: REFUSED })
  })

  it('leaves commands alone that only compare a path with what plays', async () => {
    expect((await ask('pause_sound', { soundPath: 'anything' })).ran).toBe(true)
    expect((await ask('stop_all', {})).ran).toBe(true)
  })
})
