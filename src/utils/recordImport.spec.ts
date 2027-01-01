import { describe, expect, it } from 'vitest'
import {
  chosenTab, groupsToChoose, importOrder, NEW, NO_GROUP, settleChoice, tabNameTaken,
  type ImportChoice, type RecordContext,
} from '~/utils/recordImport'

const context: RecordContext = {
  currentTab: 'Music',
  ownsSounds: true,
  tabs: [
    { name: 'All', groups: [] },
    { name: 'Music', groups: [{ id: 'g1', name: 'Intro' }] },
    { name: 'Effects', groups: [{ id: 'g2', name: 'Animals' }] },
  ],
}
const choice = (changes: Partial<ImportChoice> = {}): ImportChoice =>
  ({ tab: 'Music', newTab: '', group: NO_GROUP, newGroup: '', ...changes })
const clips = [{ path: '/tmp/a.wav', name: 'A' }]

describe('choosing where recordings go', () => {
  it('offers the groups of the chosen tab only', () => {
    expect(groupsToChoose(choice({ tab: 'Effects' }), context.tabs).map((g) => g.id)).toEqual(['g2'])
    expect(groupsToChoose(choice({ tab: NEW, newTab: 'Fresh' }), context.tabs)).toEqual([])
  })

  it('takes a new tab that is already there for that one', () => {
    expect(chosenTab(choice({ tab: NEW, newTab: ' effects ' }), context.tabs)).toBe('Effects')
    expect(chosenTab(choice({ tab: NEW, newTab: ' Fresh ' }), context.tabs)).toBe('Fresh')
  })

  it('does not take an empty name or the name of the built-in tab', () => {
    expect(['', '  ', 'All', ' all '].every(tabNameTaken)).toBe(true)
    expect(tabNameTaken('Alley')).toBe(false)
  })

  it('leaves a group behind when the tab changes', () => {
    expect(settleChoice(choice({ tab: 'Effects', group: 'g1' }), context).group).toBe(NO_GROUP)
    expect(settleChoice(choice({ group: 'g1' }), context).group).toBe('g1')
    expect(settleChoice(choice({ tab: 'Effects', group: NEW }), context).group).toBe(NEW)
  })

  it('goes back to the current tab when the chosen one is gone', () => {
    expect(settleChoice(choice({ tab: 'Deleted', group: 'g9' }), context)).toMatchObject({ tab: 'Music', group: NO_GROUP })
  })
})

describe('the order for the main window', () => {
  it('names an existing group, none, or a new one with an id of its own', () => {
    expect(importOrder(clips, choice({ group: 'g1' }), context.tabs)).toEqual({ clips, tab: 'Music', group: { id: 'g1' } })
    expect(importOrder(clips, choice(), context.tabs).group).toBeNull()
    const fresh = importOrder(clips, choice({ tab: NEW, newTab: 'Fresh', group: NEW, newGroup: ' Takes ' }), context.tabs)
    expect(fresh).toMatchObject({ tab: 'Fresh', group: { create: true }, groupName: 'Takes' })
    expect(fresh.group?.id).toBeTruthy()
  })
})
