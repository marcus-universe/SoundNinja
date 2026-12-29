import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAppStore } from '~/stores/app'

describe('selecting sounds', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('starts with a key and a click, and ends with the last sound', () => {
    const app = useAppStore()
    app.startSoundSelection('/a')
    expect(app.multiSelectActive).toBe(true)
    expect(app.selectedSoundPaths).toEqual(['/a'])
    expect(app.selectionAnchorPath).toBe('/a')
    app.toggleSoundSelection('/b')
    app.toggleSoundSelection('/a')
    expect(app.multiSelectActive).toBe(true)
    app.toggleSoundSelection('/b')
    expect(app.multiSelectActive).toBe(false)
  })

  it('ends when the selection is cleared', () => {
    const app = useAppStore()
    app.startSoundSelection('/a')
    app.clearSoundSelection()
    expect(app.multiSelectActive).toBe(false)
  })

  it('stays on without a selection when the button switched it on', () => {
    const app = useAppStore()
    app.startSoundSelection('/a')
    app.setMultiSelectActive(false)
    app.toggleMultiSelectActive()
    app.toggleSoundSelection('/a')
    app.toggleSoundSelection('/a')
    app.clearSoundSelection()
    expect(app.multiSelectActive).toBe(true)
  })

  it('follows sounds whose file moved and forgets the ones that are gone', () => {
    const app = useAppStore()
    app.startSoundSelection('/a')
    app.toggleSoundSelection('/b')
    app.openContextMenu({ x: 0, y: 0, type: 'sound', targetName: 'a', targetIndex: 0, targetPaths: ['/a', '/b'] })
    const there = new Set(['/Memes/a'])
    app.followSoundPaths(new Map([['/a', '/Memes/a']]), (p) => there.has(p))
    expect(app.selectedSoundPaths).toEqual(['/Memes/a'])
    expect(app.selectionAnchorPath).toBeNull()
    expect(app.contextMenu.targetPaths).toEqual(['/Memes/a', '/b'])
    app.followSoundPaths(new Map(), () => false)
    expect(app.multiSelectActive).toBe(false)
  })
})
