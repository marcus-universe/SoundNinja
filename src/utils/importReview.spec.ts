import { describe, expect, it } from 'vitest'
import { audioDisplayName, audioFileStem, pathKey } from './importReview'

describe('audioFileStem', () => {
  it('drops the folder and the audio extension', () => {
    expect(audioFileStem('C:\\Sounds\\Air_Horn.mp3')).toBe('Air_Horn')
    expect(audioFileStem('/home/me/sounds/rain.OGG')).toBe('rain')
    expect(audioFileStem('take 3.wav')).toBe('take 3')
  })

  it('knows the extension of older recordings', () => {
    expect(audioFileStem('old/take.flac')).toBe('take')
  })

  it('keeps what is no audio extension', () => {
    expect(audioFileStem('notes.v2.txt')).toBe('notes.v2.txt')
    expect(audioFileStem('mix.final.mp3')).toBe('mix.final')
  })

  it('gives nothing for nothing', () => {
    expect(audioFileStem('')).toBe('')
  })
})

describe('audioDisplayName', () => {
  it('turns a file name into words', () => {
    expect(audioDisplayName('Air_Horn.mp3')).toBe('Air Horn')
    expect(audioDisplayName('airHornLoud.wav')).toBe('air Horn Loud')
    expect(audioDisplayName('Take2Final.wav')).toBe('Take2 Final')
  })

  it('leaves one space between words and keeps capitals together', () => {
    expect(audioDisplayName('Air__Horn  Loud.mp3')).toBe('Air Horn Loud')
    expect(audioDisplayName('USB_Sound.mp3')).toBe('USB Sound')
    expect(audioDisplayName('ÜberLaut.ogg')).toBe('Über Laut')
  })

  it('takes a whole path as well', () => {
    expect(audioDisplayName('C:\\Recordings\\first_take.wav')).toBe('first take')
  })
})

describe('pathKey', () => {
  it('treats Windows paths that differ only in case or slashes as one file', () => {
    expect(pathKey('C:\\Sounds\\Air.mp3')).toBe(pathKey('c:/sounds/air.MP3'))
    expect(pathKey('\\\\nas\\Share\\a.wav')).toBe(pathKey('//NAS/share/A.wav'))
  })

  it('keeps case on Linux, where two names are two files', () => {
    expect(pathKey('/home/me/Air.mp3', true)).not.toBe(pathKey('/home/me/air.mp3', true))
    expect(pathKey('/home/me/Air.mp3', true)).toBe('/home/me/Air.mp3')
    // A project that came from Windows keeps Windows rules for its paths.
    expect(pathKey('C:\\Sounds\\Air.mp3', true)).toBe('c:/sounds/air.mp3')
  })

  it('ignores case on a Mac, whose paths look like those of Linux', () => {
    expect(pathKey('/Users/me/Air.mp3', false)).toBe(pathKey('/Users/me/air.mp3', false))
  })

  it('gives an empty key for no path', () => {
    expect(pathKey('')).toBe('')
  })
})
