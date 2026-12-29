import { invoke } from '@tauri-apps/api/core'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { midiInput, useMidi } from './useMidi'
import { useAppStore } from '~/stores/app'
import { useAppSettingsStore } from '~/stores/appSettings'
import { useProjectStore } from '~/stores/project'
import { requestPlay, requestStopAll } from '~/utils/boardCommands'
import type { MidiKind, MidiMessage } from '~/utils/midi'
import type { Listen } from '~/utils/tauriEvents'
import { createTeardown } from '~/utils/teardown'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), convertFileSrc: (p: string) => p }))
vi.mock('~/utils/boardCommands', () => ({ requestPlay: vi.fn(), requestStopAll: vi.fn() }))

const handlers = new Map<string, (e: { payload: unknown }) => void>()
const listen = (async (event: string, handler: (e: { payload: unknown }) => void) => {
  handlers.set(event, handler)
  return () => {}
}) as unknown as Listen

/** What the controller sends. */
function send(kind: MidiKind, number: number, value: number) {
  handlers.get('midi_message')!({ payload: { kind, channel: 1, number, value } satisfies MidiMessage })
}
const at = (kind: MidiKind, number: number) => ({ kind, channel: 1, number })

let playing: { path: string, paused: boolean, looping: boolean }[] = []

beforeEach(async () => {
  setActivePinia(createPinia())
  handlers.clear()
  playing = []
  midiInput.capture = null
  vi.mocked(requestPlay).mockClear()
  vi.mocked(requestStopAll).mockClear()
  vi.mocked(invoke).mockReset().mockImplementation(async (cmd) => (cmd === 'get_playing_sounds' ? playing : true))
  await useMidi().start(createTeardown(), listen)
})

const called = () => vi.mocked(invoke).mock.calls.map(([cmd]) => cmd)

describe('useMidi', () => {
  it('plays the sound of a key when it goes down, not when it comes up', () => {
    useProjectStore().configFile.settings.soundMidi = [{ soundId: 'horn', ...at('note', 36) }]
    send('note', 36, 100)
    send('note', 36, 0)
    send('note', 37, 100)
    expect(vi.mocked(requestPlay).mock.calls).toEqual([['horn']])
  })

  it('lets the volume follow a fader all the way, and steps it with keys', () => {
    const settings = useAppSettingsStore()
    const live = vi.spyOn(settings, 'applyOutputVolumeLive').mockImplementation(async (v) => { settings.outputVolume = v })
    settings.midiBindings = { masterVolume: at('cc', 7), volumeDown: at('note', 1) }
    for (const value of [0, 127, 30]) send('cc', 7, value)
    expect(live.mock.calls.map(([v]) => v)).toEqual([0, 1, 30 / 127])
    settings.outputVolume = 0.5
    send('note', 1, 90)
    expect(live).toHaveBeenLastCalledWith(0.45)
  })

  it('pauses, goes on, and with nothing playing starts nothing by itself', async () => {
    useAppSettingsStore().midiBindings = { playPause: at('note', 1) }
    playing = [{ path: 'a', paused: false, looping: false }]
    send('note', 1, 90)
    await vi.waitFor(() => expect(called()).toContain('pause_all'))
    playing = [{ path: 'a', paused: true, looping: false }]
    send('note', 1, 90)
    await vi.waitFor(() => expect(called()).toContain('resume_all'))
  })

  it('switches repeat, tabs and everything off', async () => {
    useAppSettingsStore().midiBindings = { loopToggle: at('note', 1), nextTab: at('note', 2), prevTab: at('note', 3), stopAll: at('note', 4) }
    playing = [{ path: 'a', paused: false, looping: false }]
    send('note', 1, 90)
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('set_playing_loop', { looping: true, soundPath: 'a' }))

    useProjectStore().configFile.tabList = [{ name: 'Memes' }, { name: 'Music' }]
    const app = useAppStore()
    send('note', 2, 90)
    expect(app.currentTab).toBe('Memes')
    send('note', 3, 90)
    send('note', 3, 90)
    expect(app.currentTab).toBe('Music')
    send('note', 4, 90)
    expect(requestStopAll).toHaveBeenCalledOnce()
  })

  it('does nothing else while a binding is being made', () => {
    useProjectStore().configFile.settings.soundMidi = [{ soundId: 'horn', ...at('note', 36) }]
    const taken: number[] = []
    midiInput.capture = (m) => { taken.push(m.number) }
    send('note', 36, 100)
    expect(taken).toEqual([36])
    expect(requestPlay).not.toHaveBeenCalled()
  })
})
