import { describe, expect, it } from 'vitest'
import { asStemsDevice, asThreads, chosenStemsModel, type StemsModel } from './stemsModels'

const model = (id: string, ready: boolean): StemsModel => ({ id, label: id, pageUrl: '', bytes: 1, ready })

describe('chosenStemsModel', () => {
  it('takes the pick when it is there', () => {
    expect(chosenStemsModel([model('a', true), model('b', true)], 'b')?.id).toBe('b')
  })

  it('takes one that is there before one that is not', () => {
    expect(chosenStemsModel([model('a', false), model('b', true)], 'a')?.id).toBe('b')
    expect(chosenStemsModel([model('a', false), model('b', true)], '')?.id).toBe('b')
  })

  it('suggests the pick, or the first, when none is there', () => {
    const none = [model('a', false), model('b', false)]
    expect(chosenStemsModel(none, 'b')?.id).toBe('b')
    expect(chosenStemsModel(none, 'gone')?.id).toBe('a')
    expect(chosenStemsModel([], 'a')).toBeUndefined()
  })
})

describe('settings from the database', () => {
  it('falls back to automatic', () => {
    expect(asStemsDevice('gpu')).toBe('gpu')
    expect(asStemsDevice('npu')).toBe('auto')
    expect(asStemsDevice(undefined)).toBe('auto')
    expect(asThreads('6')).toBe(6)
    for (const value of ['', 'x', '-2', '0', undefined, 1e9]) expect(asThreads(value)).toBe(0)
  })
})
