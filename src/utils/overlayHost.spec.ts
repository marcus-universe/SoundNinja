import { describe, expect, it } from 'vitest'
import { enterModal, modalOpen, overlayHost, reopenClosedModals } from './overlayHost'

/** What the browser's top layer holds, in drawing order: the last is in front. */
let topLayer: string[] = []

// The module needs `open`, `showModal()` and `close()` of a dialog and
// nothing else, so an object with those three stands in for the element.
function dialog(name: string) {
  const fake = {
    name,
    open: false,
    showModal() {
      fake.open = true
      topLayer.push(name)
    },
    close() {
      fake.open = false
      topLayer = topLayer.filter((n) => n !== name)
    },
  }
  return fake as unknown as HTMLDialogElement
}

describe('overlayHost', () => {
  it('is the body while no dialog is open', () => {
    expect(overlayHost()).toBe('body')
    expect(modalOpen()).toBe(false)
  })

  it('is the dialog opened last', () => {
    const settings = dialog('settings')
    const confirm = dialog('confirm')
    const leaveSettings = enterModal(settings)
    expect(overlayHost()).toBe(settings)
    const leaveConfirm = enterModal(confirm)
    expect(overlayHost()).toBe(confirm)
    expect(modalOpen()).toBe(true)

    leaveConfirm()
    expect(overlayHost()).toBe(settings)
    leaveSettings()
    expect(overlayHost()).toBe('body')
  })

  it('copes with the lower dialog closing first', () => {
    const below = dialog('below')
    const above = dialog('above')
    const leaveBelow = enterModal(below)
    const leaveAbove = enterModal(above)

    leaveBelow()
    expect(overlayHost()).toBe(above)
    // A second call must not take the other dialog off the list.
    leaveBelow()
    expect(overlayHost()).toBe(above)
    leaveAbove()
    expect(overlayHost()).toBe('body')
  })
})

describe('reopenClosedModals', () => {
  /** Opens the dialogs in the given order and returns the function that takes them all away. */
  function openAll(...dialogs: HTMLDialogElement[]) {
    topLayer = []
    const leaves = dialogs.map((d) => {
      d.showModal()
      return enterModal(d)
    })
    return () => leaves.forEach((leave) => leave())
  }

  it('does nothing while every dialog is open', () => {
    const leave = openAll(dialog('settings'), dialog('saving'))
    expect(reopenClosedModals()).toBe(false)
    expect(topLayer).toEqual(['settings', 'saving'])
    leave()
  })

  it('keeps the order when the browser closed all of them', () => {
    const settings = dialog('settings')
    const saving = dialog('saving')
    const leave = openAll(settings, saving)
    // The `close` events arrive front first; whoever calls first reopens all.
    saving.close()
    settings.close()

    expect(reopenClosedModals()).toBe(true)
    expect(topLayer).toEqual(['settings', 'saving'])
    expect(reopenClosedModals()).toBe(false)
    leave()
  })

  it('puts a lower dialog back under the ones that stayed open', () => {
    const settings = dialog('settings')
    const confirm = dialog('confirm')
    const saving = dialog('saving')
    const leave = openAll(settings, confirm, saving)
    confirm.close()

    expect(reopenClosedModals()).toBe(true)
    expect(topLayer).toEqual(['settings', 'confirm', 'saving'])
    leave()
  })

  it('leaves a dialog alone that is no longer on the list', () => {
    const settings = dialog('settings')
    const gone = dialog('gone')
    const leaveSettings = enterModal(settings)
    settings.showModal()
    const leaveGone = enterModal(gone)
    gone.showModal()
    topLayer = ['settings', 'gone']
    leaveGone()
    gone.close()

    expect(reopenClosedModals()).toBe(false)
    expect(topLayer).toEqual(['settings'])
    leaveSettings()
  })
})
