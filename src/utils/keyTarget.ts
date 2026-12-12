/**
 * Whether Enter or Space belongs to the control that has the focus, or is
 * free for a shortcut bound to the same key.
 */
import { modalOpen } from '~/utils/overlayHost'

/** What Enter and Space press when it has the focus. */
const PRESSABLE = 'button, a[href], summary, [role="button"], [role="menuitem"], [role="option"], [role="tab"]'

// Whether the keyboard put the focus where it is. `:focus-visible` cannot
// answer that for a key handler: the browser turns it on for a button that
// was clicked the moment any key goes down, which is when the handler asks.
// So the last thing the user did before the focus moved is noted here.
let keyboardLast = false
let focusedByKeyboard = false
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { keyboardLast = false }, true)
  window.addEventListener('keydown', () => { keyboardLast = true }, true)
  window.addEventListener('focusin', () => { focusedByKeyboard = keyboardLast }, true)
}

/**
 * True when the last thing the user did was press a key or a controller
 * button, not point at something. A controller marks itself on the root
 * element (`data-input="pad"`, see `useFocusNav`) until the next pointer press.
 */
export function keyboardUsedLast(): boolean {
  return keyboardLast || document.documentElement.dataset.input === 'pad'
}

/**
 * True when the key press is meant for the focused control: in a dialog,
 * where the focus is put on a button for exactly that, and wherever the
 * keyboard moved the focus there. A button that was clicked keeps the focus
 * too, and there the shortcut wins, so that Space as "stop all" still works
 * after a click on the board.
 */
export function pressesFocusedControl(e: KeyboardEvent): boolean {
  if (e.key !== 'Enter' && e.key !== ' ') return false
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false
  const target = e.target
  if (!(target instanceof Element) || !target.matches(PRESSABLE)) return false
  return modalOpen() || focusedByKeyboard
}
