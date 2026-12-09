import { describe, expect, it } from 'vitest'
import { defaultSettings } from './db'
import { legacyToProjectConfig } from './legacyConfig'

describe('legacyToProjectConfig', () => {
  it('turns tab names into tab objects', () => {
    const config = legacyToProjectConfig({ tabList: ['All', 'Memes'] })
    expect(config.tabList).toEqual([{ name: 'All' }, { name: 'Memes' }])
  })

  it('keeps tabs that are objects already', () => {
    const tabs = [{ name: 'All' }, { name: 'Memes', color: '#ff0000' }]
    expect(legacyToProjectConfig({ tabList: tabs }).tabList).toEqual(tabs)
  })

  it('replaces the hue of the first versions by the default theme', () => {
    const config = legacyToProjectConfig({ settings: { hue: 210 } })
    expect(config.settings.theme).toBe('soundninja')
    expect('hue' in config.settings).toBe(false)
  })

  it('keeps a theme that is set', () => {
    const config = legacyToProjectConfig({ settings: { theme: 'custom', customCss: ':root{}' } })
    expect(config.settings.theme).toBe('custom')
    expect(config.settings.customCss).toBe(':root{}')
  })

  it('fills in every setting the old file lacks', () => {
    const config = legacyToProjectConfig({ settings: { overlapSounds: true } })
    expect(config.settings).toEqual({ ...defaultSettings(), overlapSounds: true })
  })

  it('gives an empty board for an empty file', () => {
    expect(legacyToProjectConfig({})).toEqual({
      settings: defaultSettings(),
      tabList: [],
      files: [],
      separators: [],
      tags: [],
    })
  })

  it('does not change what it was given', () => {
    const old = { settings: { hue: 12 }, tabList: ['All'] }
    legacyToProjectConfig(old)
    expect(old).toEqual({ settings: { hue: 12 }, tabList: ['All'] })
  })

  it('hands sounds, separators and tags on as they are', () => {
    const files = [{ name: 'Airhorn', path: 'C:/s/airhorn.mp3' }]
    const separators = [{ id: 's1' }]
    const tags = [{ id: 't1', name: 'Loud' }]
    const config = legacyToProjectConfig({ files, separators, tags })
    expect(config.files).toBe(files)
    expect(config.separators).toBe(separators)
    expect(config.tags).toBe(tags)
  })
})
