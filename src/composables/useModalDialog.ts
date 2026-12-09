/**
 * Opens a `<dialog>` element as a modal for as long as its component is
 * mounted. The parent decides with `v-if` whether the dialog exists; this
 * only makes the element behave like one.
 *
 * `showModal()` gives what an overlay built from a `<div>` has to rebuild by
 * hand: the rest of the window cannot be clicked or tabbed into, focus stays
 * inside, and Escape asks to close. When the component is removed the focus
 * goes back to where it was before the dialog opened.
 */
import { onBeforeUnmount, onMounted, type Ref } from 'vue'
import { enterModal, overlayHost, reopenClosedModals } from '~/utils/overlayHost'

export interface ModalDialogOptions {
  /** Whether Escape and a click beside the panel may close the dialog right now. */
  closable: () => boolean
  /** The user asked to close. The parent removes the dialog, or keeps it. */
  onDismiss: () => void
  /** Whether a press landed beside the panel, on the dimmed area. */
  isBeside: (target: EventTarget | null) => boolean
}

// Dialogs that opened without a click in between (an error that comes up
// over the settings) get one Escape all at once from the browser, one after
// the other. The key is meant for the dialog in front, so whatever arrives
// within this time of a request that was answered belongs to the same key
// press. Far below the time between two presses, far above the time between
// the two events.
const SAME_REQUEST_MS = 50
let lastAnswered = Number.NEGATIVE_INFINITY

/** Put on the element while its parent fades it out, see `onBeforeUnmount` below. */
const LEAVING_CLASS = 'modal-base--leaving'

/**
 * What takes the focus when a dialog opens: the element marked `autofocus`,
 * else the first field or button of the content, else the first control at
 * all (the close button). Without this the browser picks the first control
 * in the document, which is the close button of the header.
 *
 * A dialog whose first button throws work away marks another one with
 * `autofocus`: Enter must not be enough to lose something.
 *
 * Only the dialog's own content counts, its first child. The title bar is
 * put into the dialog beside it, and a dialog with nothing to press (a
 * progress bar) would otherwise start on the button that closes the window.
 * Such a dialog takes the focus itself, for which it needs a `tabindex`;
 * a dialog with controls is left as the browser made it.
 */
function focusStart(dialog: HTMLDialogElement): void {
  const own = dialog.firstElementChild ?? dialog
  const controls = 'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'
  const start = own.querySelector<HTMLElement>('[autofocus]:not([disabled])')
    ?? own.querySelector<HTMLElement>(`[data-dialog-content] :is(${controls})`)
    ?? own.querySelector<HTMLElement>(controls)
  if (start) {
    start.focus()
    return
  }
  dialog.tabIndex = -1
  dialog.focus()
}

/**
 * Binds the modal behaviour to the `<dialog>` in `el`. Returns the handlers
 * to put on that element: `cancel`, `close`, `pointerdown` and `pointerup`.
 */
export function useModalDialog(el: Ref<HTMLDialogElement | null>, options: ModalDialogOptions) {
  let leave: (() => void) | null = null
  let unmounting = false

  onMounted(() => {
    const dialog = el.value
    if (!dialog) return
    dialog.showModal()
    leave = enterModal(dialog)
    focusStart(dialog)
  })

  onBeforeUnmount(() => {
    unmounting = true
    leave?.()
    leave = null
    const dialog = el.value
    if (!dialog) return
    // Closing while the element is still in the page is what lets the
    // browser put the focus back where it was when the dialog opened.
    if (dialog.open) dialog.close()
    // A parent that fades the dialog out (`<Transition>`) keeps the element
    // in the page for that long, and a closed dialog is not drawn. The class
    // draws it; `inert` keeps keys and clicks away from what is going.
    dialog.inert = true
    dialog.classList.add(LEAVING_CLASS)
  })

  /**
   * Escape, or the back gesture: never closes by itself, the parent is asked.
   *
   * Only the dialog on top answers, and one request closes one dialog: see
   * `SAME_REQUEST_MS`. The front dialog is gone by the time the browser
   * asks the one below, so being on top is not enough to go by.
   */
  function onCancel(event: Event) {
    event.preventDefault()
    const now = performance.now()
    if (now - lastAnswered < SAME_REQUEST_MS || overlayHost() !== el.value) return
    lastAnswered = now
    if (options.closable()) options.onDismiss()
  }

  /**
   * The browser closed the dialog although it is still mounted: it lets a
   * second Escape through when the first was refused. A dialog that is
   * still mounted is still wanted (a save in progress must keep the window
   * blocked), so it is opened again, together with any other the same key
   * closed and in the order they were in.
   */
  function onClose() {
    if (unmounting || !reopenClosedModals()) return
    const front = overlayHost()
    if (typeof front !== 'string') focusStart(front)
  }

  // A click beside the panel closes. Press and release must both land on
  // the dimmed area, so that a text selection dragged out of a field does
  // not close the dialog.
  let pressedOutside = false
  function onPointerDown(event: PointerEvent) {
    pressedOutside = options.isBeside(event.target)
  }
  function onPointerUp(event: PointerEvent) {
    const outside = pressedOutside && options.isBeside(event.target)
    pressedOutside = false
    if (outside && options.closable()) options.onDismiss()
  }

  return { onCancel, onClose, onPointerDown, onPointerUp }
}
