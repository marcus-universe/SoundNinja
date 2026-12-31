import { describe, expect, it } from 'vitest'
import { isStemsEngineMissing, stemsMemoryShort, stemsStatusLine } from './stemsStatus'

const event = (stage: string, percent = 0, message = '') => ({ stage, percent, message })

describe('stemsStatusLine', () => {
  it('names each step of the engine by a locale key', () => {
    expect(stemsStatusLine(event('download', 12, 'Downloading BS-RoFormer model…'))).toEqual({ key: 'recordEditor.stemsDownloading' })
    expect(stemsStatusLine(event('load', 0, 'Loading ONNX model…'))).toEqual({ key: 'recordEditor.stemsLoading' })
    expect(stemsStatusLine(event('start', 0, 'Starting stem separation…'))).toEqual({ key: 'recordEditor.stemsPreparing' })
  })

  it('counts while the sound is separated', () => {
    expect(stemsStatusLine(event('infer', 41.6, 'Separating… 5/12'))).toEqual({ key: 'recordEditor.stemsPercent', count: 42 })
  })

  it('keeps the count between 0 and 100', () => {
    expect(stemsStatusLine(event('infer', 140))).toEqual({ key: 'recordEditor.stemsPercent', count: 100 })
    expect(stemsStatusLine(event('infer', Number.NaN))).toEqual({ key: 'recordEditor.stemsPercent', count: 0 })
  })

  it('empties the line when a step is over', () => {
    expect(stemsStatusLine(event('done', 100, 'Done'))).toBeNull()
    expect(stemsStatusLine(event('download', 100, 'Model ready'))).toBeNull()
  })

  it('shows the note of a stage it does not know', () => {
    expect(stemsStatusLine(event('warmup', 0, 'Warming up…'))).toBe('Warming up…')
    expect(stemsStatusLine(event('warmup'))).toBe('warmup')
  })
})

describe('isStemsEngineMissing', () => {
  it('knows the answer of a build without the engine', () => {
    expect(isStemsEngineMissing('STEMS_ENGINE_UNAVAILABLE: Stem separation engine is not compiled into this build.')).toBe(true)
    expect(isStemsEngineMissing(new Error('disk full'))).toBe(false)
  })
})

describe('stemsMemoryShort', () => {
  it('reads both numbers out of the error', () => {
    expect(stemsMemoryShort('STEMS_LOW_MEMORY:3200000000:8500000000')).toEqual({ free: 3.2e9, needed: 8.5e9 })
  })

  it('leaves other errors alone', () => {
    expect(stemsMemoryShort('Stem separation already running')).toBeNull()
    expect(stemsMemoryShort(null)).toBeNull()
  })
})
