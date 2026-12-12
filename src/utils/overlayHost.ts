/**
 * Which modal dialogs are open, and where menus, tooltips and pickers that
 * leave their parent have to go.
 *
 * A modal `<dialog>` sits in the browser's top layer and makes the rest of
 * the page inert. A menu appended to `<body>` would be drawn behind it and
 * could not be clicked. So what floats is put into the dialog that is on top,
 * and into `<body>` when no dialog is open.
 */
import { shallowRef } from 'vue'

/** Open modals, the one in front last. */
const open: HTMLDialogElement[] = []
const top = shallowRef<HTMLDialogElement | null>(null)

/**
 * Says that `dialog` has been opened as a modal. Gives back the function to
 * call when it is taken away; calling it twice does nothing the second time.
 *
 * Dialogs can be taken away in any order: the host is always the one opened
 * last of those left, which is the one the browser shows on top as long as
 * {@link reopenClosedModals} is what reopens them.
 */
export function enterModal(dialog: HTMLDialogElement): () => void {
  open.push(dialog)
  top.value = dialog
  return () => {
    const at = open.lastIndexOf(dialog)
    if (at < 0) return
    open.splice(at, 1)
    top.value = open[open.length - 1] ?? null
  }
}

/**
 * Opens again every dialog on the list that the browser has closed, and
 * says whether there was one.
 *
 * The browser closes a dialog on the second Escape when the first was
 * refused, and closes several at once when they opened without a click in
 * between. `showModal()` always puts a dialog on top, so opening a lower one
 * by itself would lay it over the one that belongs in front. Everything
 * from the first closed dialog upward is therefore opened again, in the
 * order of the list.
 */
export function reopenClosedModals(): boolean {
  const first = open.findIndex((dialog) => !dialog.open)
  if (first < 0) return false
  for (const dialog of open.slice(first)) {
    if (dialog.open) dialog.close()
    dialog.showModal()
  }
  return true
}

/**
 * The target for `<Teleport :to>`: the modal dialog on top, or `'body'`.
 * Reactive, so a teleport that is already rendered moves when a dialog opens
 * or closes.
 */
export function overlayHost(): HTMLDialogElement | string {
  return top.value ?? 'body'
}

/** Whether a modal dialog is open. Reactive like {@link overlayHost}. */
export function modalOpen(): boolean {
  return top.value !== null
}

/** The modal dialog in front, or null. Reactive like {@link overlayHost}. */
export function topModal(): HTMLDialogElement | null {
  return top.value
}
