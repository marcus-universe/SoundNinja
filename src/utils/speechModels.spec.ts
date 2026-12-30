import { describe, expect, it } from 'vitest'
import { chosenModel, megabytes, type SpeechModel } from './speechModels'

function model(id: string, given: Partial<SpeechModel> = {}): SpeechModel {
  return { id, label: id, pageUrl: '', speaks: true, recommended: false, ready: false, bytes: 0, ...given }
}

describe('chosenModel', () => {
  it('takes what the user picked, downloaded or not', () => {
    const models = [model('small', { recommended: true, ready: true }), model('whisper')]
    expect(chosenModel(models, 'whisper')?.id).toBe('whisper')
  })

  it('leaves a pick that does not know the language', () => {
    const models = [model('small', { speaks: false }), model('whisper', { recommended: true })]
    expect(chosenModel(models, 'small')?.id).toBe('whisper')
  })

  it('stays with a downloaded model when nothing was picked', () => {
    const models = [model('small', { recommended: true }), model('whisper', { ready: true })]
    expect(chosenModel(models, '')?.id).toBe('whisper')
    models[0]!.ready = true
    expect(chosenModel(models, '')?.id).toBe('small')
  })

  it('suggests the recommended one to start with', () => {
    expect(chosenModel([model('tiny'), model('small', { recommended: true })], '')?.id).toBe('small')
    expect(chosenModel([], 'small')).toBeUndefined()
  })
})

describe('megabytes', () => {
  it('rounds to whole ones', () => {
    expect(megabytes(59_707_625, 'en')).toBe('60 MB')
  })
})
