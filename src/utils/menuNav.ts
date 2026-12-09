/**
 * Keys inside a menu.
 *
 * A menu is a "level": an element marked `data-menu-level` whose controls take
 * the focus one at a time. Arrow Up and Down walk them and wrap around, Home
 * and End jump to the ends, a typed letter jumps to the next entry that starts
 * with it, Arrow Right opens what a row leads to or unfolds, Arrow Left folds
 * it again, and Escape leaves the level.
 * Tab leaves the menu: it closes and the focus goes on from where the menu
 * was opened.
 *
 * A level may hold more than menu items (the volume slider, colour fields).
 * Those keep the keys they need themselves: a slider keeps Left and Right, a
 * text field keeps its caret keys and its letters. Home and End on a slider
 * walk the menu like anywhere else in it; they would otherwise throw the
 * value to its limit, a volume to silence, on the way to the first entry.
 */

/** What can take the focus inside a level. */
const STOPS = [
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex="0"]',
].join(', ')

const LEVEL = '[data-menu-level]'

/** Fields the caret keys and typed letters belong to. */
const TEXT_FIELD = [
  'input:not([type])',
  'input[type="text"]',
  'input[type="search"]',
  'input[type="number"]',
  'input[type="url"]',
  'input[type="email"]',
  'input[type="password"]',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable="false"])',
].join(', ')

/** Controls that change their own value with Arrow Up and Down. */
const OWN_VERTICAL = 'input[type="number"], select, textarea'

/** Letters typed with longer pauses than this start a new search. */
const TYPEAHEAD_MS = 600

/**
 * The position `delta` steps on from `from` among `count` entries, wrapping at
 * both ends. From outside the list (`from < 0`) it is the first entry going
 * down and the last going up. -1 when there is nothing to step to.
 */
export function step(count: number, from: number, delta: 1 | -1): number {
  if (count <= 0) return -1
  if (from < 0) return delta > 0 ? 0 : count - 1
  return (from + delta + count) % count
}

/**
 * The entry the typed letters select, or -1.
 *
 * One letter, or the same letter again and again, moves on to the next entry
 * that starts with it, so that "s s s" walks all entries under S. Different
 * letters spell a longer start and keep the current entry while it matches.
 */
export function typeahead(labels: readonly string[], from: number, typed: string): number {
  let needle = typed.toLocaleLowerCase()
  const count = labels.length
  if (!needle || !count) return -1
  const letters = [...needle]
  const repeated = letters.every((letter) => letter === letters[0])
  if (repeated) needle = letters[0] ?? needle
  const first = repeated ? from + 1 : Math.max(from, 0)
  for (let i = 0; i < count; i++) {
    const index = (first + i) % count
    if ((labels[index] ?? '').trim().toLocaleLowerCase().startsWith(needle)) return index
  }
  return -1
}

/**
 * The controls of a level that can take the focus now, in document order.
 * Those of a level nested in it (a submenu drawn inside its row) are its own.
 */
export function stopsOf(level: HTMLElement): HTMLElement[] {
  return [...level.querySelectorAll<HTMLElement>(STOPS)].filter(
    (el) => el.closest(LEVEL) === level && el.getClientRects().length > 0,
  )
}

/** True for a field the user types into. */
function isTextField(el: Element): boolean {
  return el.matches(TEXT_FIELD)
}

/**
 * True when the key press happens inside a menu, the menu bar or an open
 * list (`data-owns-keys`). That owns every key, typed letters included, and
 * the app's shortcuts stand down.
 */
export function inMenu(target: EventTarget | null): boolean {
  return typeof Element !== 'undefined'
    && target instanceof Element
    && !!target.closest(`${LEVEL}, [role="menubar"], [data-owns-keys]`)
}

export interface MenuLevel {
  /** Leaves the level: closes the menu, or returns to the row a submenu hangs from. */
  back: () => void
  /** True for a submenu, which Arrow Left leaves as well. */
  submenu?: boolean
  /**
   * Gets the Arrow Left and Right the level has no use for itself. Under a
   * menu bar they move on to the neighbouring menu.
   */
  across?: (delta: 1 | -1) => void
  /** Runs before a key moves the focus to another control of the level. */
  beforeMove?: () => void
  /**
   * Tab: closes every level and puts the focus back where the menu came
   * from, synchronously. The browser then moves it on from there.
   */
  leave: () => void
}

let typed = ''
let typedAt = 0
let pointerX = -1
let pointerY = -1

/**
 * The `pointermove` handler of a level: the entry under the mouse takes the
 * focus, so that there is one highlighted entry and not one for the mouse and
 * one for the keyboard. Only a pointer that really moved counts. An entry
 * that slides under a resting mouse while the keyboard is in use must not
 * pull the focus back.
 */
export function onMenuPointerMove(e: PointerEvent): void {
  if (e.pointerType === 'touch') return
  if (e.clientX === pointerX && e.clientY === pointerY) return
  pointerX = e.clientX
  pointerY = e.clientY
  const item = e.target instanceof Element ? e.target.closest<HTMLElement>('[role^="menuitem"]') : null
  if (item && !item.matches(':disabled') && item !== document.activeElement) item.focus({ preventScroll: true })
}

/**
 * The `keydown` handler of a level. Bind it on the element that carries
 * `data-menu-level`. Enter and Space are left to the focused button, which
 * the browser clicks; a row that opens something on a click therefore opens
 * it from the keyboard too, and Arrow Right is one more way to click it.
 */
export function onMenuKeydown(e: KeyboardEvent, level: MenuLevel): void {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const root = e.currentTarget
  const target = e.target
  if (!(root instanceof HTMLElement) || !(target instanceof HTMLElement)) return
  // A key a nested level let through is not this level's to act on.
  if (target.closest(LEVEL) !== root) return

  const text = isTextField(target)
  const horizontal = text || target.matches('input[type="range"]')
  const stops = stopsOf(root)
  const at = stops.indexOf(target)
  let to = -1

  switch (e.key) {
    case 'Escape':
      level.back()
      break
    case 'Tab':
      level.leave()
      return
    case 'ArrowDown':
    case 'ArrowUp':
      if (target.matches(OWN_VERTICAL)) return
      to = step(stops.length, at, e.key === 'ArrowDown' ? 1 : -1)
      break
    case 'Home':
    case 'End':
      if (text) return
      to = e.key === 'Home' ? 0 : stops.length - 1
      break
    case 'ArrowRight':
      if (horizontal) return
      if (target.matches('[aria-haspopup], [aria-expanded="false"]')) target.click()
      else if (level.across) level.across(1)
      else return
      break
    case 'ArrowLeft':
      if (horizontal) return
      // A row that unfolded entries below itself folds them again.
      if (target.matches('[aria-expanded="true"]:not([aria-haspopup])')) target.click()
      else if (level.submenu) level.back()
      else if (level.across) level.across(-1)
      else return
      break
    default: {
      if (text || e.key.length !== 1 || e.key === ' ') return
      typed = e.timeStamp - typedAt > TYPEAHEAD_MS ? e.key : typed + e.key
      typedAt = e.timeStamp
      to = typeahead(stops.map((stop) => stop.textContent ?? ''), at, typed)
      if (to < 0) return
    }
  }

  e.preventDefault()
  e.stopPropagation()
  const next = stops[to]
  if (next && next !== target) {
    level.beforeMove?.()
    next.focus()
  }
}
