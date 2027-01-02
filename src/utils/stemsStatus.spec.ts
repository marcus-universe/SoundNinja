import { describe, expect, it } from 'vitest'
import { formatSpan, isStemsEngineMissing, stemsMemoryShort, stemsShown, stemsStatusLine } from './stemsStatus'

const event = (stage: string, percent = 0, message = '') => ({ stage, percent, message })

describe('stemsStatusLine', () => {
  it('names each step of the engine by a locale key', () => {
    expect(stemsStatusLine(event('download', 12, 'Downloading BS-RoFormer model…'))).toEqual({ key: 'recordEditor.stemsDownloading' })
    expect(stemsStatusLine(event('load', 0, 'Loading ONNX model…'))).toEqual({ key: 'recordEditor.stemsLoading' })
    expect(stemsStatusLine(event('infer', 40, 'Separating… 2/5'))).toEqual({ key: 'recordEditor.stemsPreparing' })
    expect(stemsStatusLine({ ...event('infer', 40), onCard: true })).toEqual({ key: 'recordEditor.stemsOnCard' })
    expect(stemsStatusLine(event('check', 0, 'Trying the graphics card…'))).toEqual({ key: 'recordEditor.stemsTryingCard' })
  })

  it('says nothing when a step is over', () => {
    expect(stemsStatusLine(event('done', 100, 'Done'))).toBeNull()
    expect(stemsStatusLine(event('download', 100, 'Model ready'))).toBeNull()
  })

  it('shows the note of a stage it does not know', () => {
    expect(stemsStatusLine(event('warmup', 0, 'Warming up…'))).toEqual({ text: 'Warming up…' })
    expect(stemsStatusLine(event('warmup'))).toEqual({ text: 'warmup' })
  })
})

describe('stemsShown', () => {
  const block = { ...event('infer', 20), nextPercent: 40, blockSeconds: 10, secondsLeft: 40 }

  it('moves without a time as long as that is a rough guess', () => {
    expect(stemsShown({ ...event('infer'), nextPercent: 20, blockSeconds: 10 }, 5)).toEqual({ percent: 10, secondsLeft: null })
  })

  it('says nothing before the model is at work', () => {
    expect(stemsShown(event('load'), 5)).toEqual({ percent: null, secondsLeft: null })
  })

  it('moves on between two events', () => {
    expect(stemsShown(block, 0)).toEqual({ percent: 20, secondsLeft: 40 })
    expect(stemsShown(block, 5)).toEqual({ percent: 30, secondsLeft: 35 })
  })

  it('waits before the end of a block that takes longer', () => {
    const late = stemsShown(block, 60)
    expect(late.percent).toBeCloseTo(39)
    expect(late.secondsLeft).toBeCloseTo(30.5)
  })

  it('shows a download as far as it is', () => {
    expect(stemsShown(event('download', 12), 9)).toEqual({ percent: 12, secondsLeft: null })
    expect(stemsShown(event('download', Number.NaN), 9).percent).toBe(0)
  })
})

describe('formatSpan', () => {
  it('rounds the more the longer it is', () => {
    expect(formatSpan(7.2, 'en')).toBe('8 sec')
    expect(formatSpan(31, 'en')).toBe('35 sec')
    expect(formatSpan(184, 'en')).toBe('3 min 10 sec')
    expect(formatSpan(120, 'en')).toBe('2 min')
    expect(formatSpan(754, 'en')).toBe('13 min')
    expect(formatSpan(0, 'en')).toBe('1 sec')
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
