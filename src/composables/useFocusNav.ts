/**
 * Moving the focus with the arrow keys and with a game controller.
 *
 * Both feed the same intents (move, activate, back, menu, …), so a
 * controller does exactly what the keyboard does. Where the focus goes is
 * worked out in `utils/focusNav`; this file finds the controls on screen and
 * listens to the keys and the controller.
 *
 * The window is cut into regions (`data-nav-region`): the menu bar, the
 * navbar, the tabs, the board and the player. F6 jumps from one to the next.
 * The board and the tab strip are a single Tab stop each (a roving
 * tabindex, see {@link useRovingFocus}); the arrow keys move inside them.
 *
 * The controller is only read while one is connected and the window has the
 * focus: a soundboard often runs next to a game, and the game's input must
 * not move anything here.
 */
import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue'
import { useAppStore } from '~/stores/app'
import { requestStopAll } from '~/utils/boardCommands'
import {
  createRepeater,
  createTwinFilter,
  cycleIndex,
  inColumnsOf,
  nextInSections,
  stickDirection,
  stickyColumn,
  wrapIndex,
  type NavBox,
  type NavDirection,
} from '~/utils/focusNav'
import { inMenu } from '~/utils/menuNav'
import { topModal } from '~/utils/overlayHost'

const FOCUSABLE = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]',
].join(', ')

/** The regions in the order F6 visits them. */
const REGION_ORDER = ['menubar', 'navbar', 'tabs', 'board', 'player']

/** Text fields and controls that use the arrow keys themselves. */
const OWN_ARROWS = [
  'textarea',
  'select',
  '[contenteditable="true"]',
  'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="color"]):not([type="file"])',
  '[role="slider"]',
  '[role="listbox"]',
  '[role="combobox"]',
  '[role="radiogroup"]',
].join(', ')

/** Whether `el` can take the focus now: shown, not disabled, not inert. */
function canFocus(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false
  if (el.closest('[inert]')) return false
  const tabindex = el.getAttribute('tabindex')
  // A box that only takes the focus from script (a menu, a pane) is not a
  // control; the items of a roving group are.
  if (tabindex === '-1' && !el.hasAttribute('data-nav-item')) return false
  if (el.getAttribute('aria-hidden') === 'true') return false
  // Reached with Tab only: it uses the arrow keys itself.
  if (el.hasAttribute('data-nav-skip')) return false
  const rect = el.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return false
  if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true } as CheckVisibilityOptions)
  return getComputedStyle(el).visibility !== 'hidden'
}

/** Where the focus may go: the dialog in front, or the whole window. */
function scope(): ParentNode {
  return topModal() ?? document
}

function controlsIn(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll(FOCUSABLE)].filter((el): el is HTMLElement =>
    canFocus(el)
    // Popups that teleported into the scope own their keys.
    && !el.closest('[data-menu-level], [data-owns-keys]'),
  )
}

const boxOf = (el: Element): NavBox => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
}

function regionOf(el: Element | null): HTMLElement | null {
  return (el?.closest('[data-nav-region]') as HTMLElement | null) ?? null
}

/** The parts of the board (`data-nav-section`): the loose sounds and the groups. */
export function boardSections(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[data-nav-section]')]
}

/**
 * The control next to `active` in direction `dir`, or null. Where the
 * controls are in sections, up and down keep to the section's column.
 */
export function neighbour(active: HTMLElement, others: HTMLElement[], dir: NavDirection, column?: number | null): HTMLElement | null {
  const board = active.closest('[data-nav-section]')?.closest('[data-nav-region]')
  const sections = board ? boardSections(board) : []
  const sectionOf = (el: HTMLElement) => sections.indexOf(el.closest('[data-nav-section]') as HTMLElement)
  const at = nextInSections(
    boxOf(active), sectionOf(active), others.map(boxOf), others.map(sectionOf), sections.map(boxOf), dir, column ?? undefined,
  )
  return at >= 0 ? others[at]! : null
}

/** The control a region hands the focus to: its Tab stop, or its first control. */
function entryOf(region: HTMLElement): HTMLElement | null {
  const items = controlsIn(region)
  return items.find((el) => el.getAttribute('tabindex') === '0' && el.hasAttribute('data-nav-item'))
    ?? items.find((el) => el.getAttribute('aria-current') === 'true' || el.classList.contains('active'))
    ?? items[0]
    ?? null
}

function focusControl(el: HTMLElement): void {
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** Nearest box above `el` that scrolls, or the page. */
function scrollerOf(el: Element | null): Element {
  for (let at = el; at && at !== document.body; at = at.parentElement) {
    const style = getComputedStyle(at)
    if (/(auto|scroll)/.test(style.overflowY) && at.scrollHeight > at.clientHeight) return at
  }
  return document.scrollingElement ?? document.documentElement
}

/** Shows the focus ring for focus moved by a controller (see base/_focus.scss). */
function markInput(kind: 'pad' | null): void {
  if (kind) document.documentElement.dataset.input = kind
  else delete document.documentElement.dataset.input
}

/**
 * Keeps one item of a group a Tab stop (`tabindex="0"`) and every other at
 * -1: the last one that had the focus, or the first. Items carry
 * `data-nav-item` and are rendered with `tabindex="-1"`.
 */
export function useRovingFocus(root: Ref<HTMLElement | null>, itemSelector = '[data-nav-item]'): void {
  let current: HTMLElement | null = null
  let queued = 0

  // What is folded away (`inert`) cannot take the focus, so it is no Tab stop.
  const items = () => [...(root.value?.querySelectorAll<HTMLElement>(itemSelector) ?? [])]
    .filter((el) => !el.closest('[inert]'))

  function settle(): void {
    queued = 0
    const all = items()
    if (!all.length) return
    if (!current || !all.includes(current)) {
      current = all.find((el) => el.getAttribute('aria-current') === 'true' || el.classList.contains('active')) ?? all[0]!
    }
    for (const el of all) {
      const want = el === current ? '0' : '-1'
      if (el.getAttribute('tabindex') !== want) el.setAttribute('tabindex', want)
    }
  }

  const queue = () => { queued ||= requestAnimationFrame(settle) }

  function onFocusIn(e: FocusEvent): void {
    const item = (e.target as Element | null)?.closest?.(itemSelector) as HTMLElement | null
    if (!item || !root.value?.contains(item)) return
    current = item
    settle()
  }

  let observer: MutationObserver | null = null
  onMounted(() => {
    watch(root, (el, _old, onCleanup) => {
      if (!el) return
      el.addEventListener('focusin', onFocusIn)
      observer = new MutationObserver(queue)
      observer.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['inert'] })
      settle()
      onCleanup(() => {
        el.removeEventListener('focusin', onFocusIn)
        observer?.disconnect()
        observer = null
      })
    }, { immediate: true })
  })
  onBeforeUnmount(() => {
    if (queued) cancelAnimationFrame(queued)
  })
}

/** Standard-mapping button numbers (W3C Gamepad, "standard" layout). */
const PAD = {
  a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9,
  up: 12, down: 13, left: 14, right: 15,
} as const
const DIRECTIONS: NavDirection[] = ['up', 'down', 'left', 'right']
/** Right stick scrolls this many pixels per frame at full tilt. */
const SCROLL_SPEED = 22

/**
 * Starts the arrow-key and controller navigation for the main window.
 * Call during setup; it stops with the component.
 */
export function useFocusNav(): void {
  const appStore = useAppStore()
  const twins = createTwinFilter()
  let column: number | null = null

  // ── Focus per tab ────────────────────────────────────────────────────────
  // Switching tabs replaces every sound on the board, and the focused one
  // with them: the focus would fall to the page. Each tab remembers the
  // sound that had the focus, and gets it back when the tab comes back.
  const focusedInTab = new Map<string, string>()
  let restoring = 0
  watch(() => appStore.currentTab, (next, prev) => {
    const active = document.activeElement
    const sound = active instanceof HTMLElement ? active.closest<HTMLElement>('[data-nav-region="board"] [data-sound-path]') : null
    if (sound?.dataset.soundPath) focusedInTab.set(prev, sound.dataset.soundPath)
    if (!sound) return
    // The old tab's sounds may still be fading out and the new ones fading
    // in, so this keeps looking for a moment. After the first frame it only
    // steps in when the focus has fallen to the page, never against a move.
    const run = ++restoring
    let frames = 0
    const find = () => {
      if (run !== restoring || topModal()) return
      const lost = !document.activeElement || document.activeElement === document.body
      const board = document.querySelector<HTMLElement>('[data-nav-region="board"]')
      if (board && (lost || frames === 0)) {
        const want = focusedInTab.get(next)
        const target = [...board.querySelectorAll<HTMLElement>('[data-sound-path]')]
          .find((el) => el.dataset.soundPath === want && canFocus(el))
          ?? (lost ? entryOf(board) : null)
        if (target && target !== document.activeElement) focusControl(target)
      }
      if (++frames < 40) requestAnimationFrame(find)
    }
    requestAnimationFrame(find)
  }, { flush: 'pre' })

  // ── Intents ──────────────────────────────────────────────────────────────
  /**
   * Hands a controller press to the focused control as the key it stands
   * for, where that control handles keys itself (a menu, a list, the colour
   * picker). Says whether the control took it.
   */
  function pressKey(key: string): boolean {
    const el = document.activeElement
    if (!(el instanceof HTMLElement) || el === document.body) return false
    if (!inMenu(el) && !el.closest(OWN_ARROWS)) return false
    const event = new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true, composed: true })
    el.dispatchEvent(event)
    return event.defaultPrevented
  }

  function move(dir: NavDirection, source: 'key' | 'pad'): boolean {
    if (!twins.accept(dir, source, performance.now())) return true
    const KEYS: Record<NavDirection, string> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }
    if (source === 'pad' && pressKey(KEYS[dir])) return true
    const active = document.activeElement
    const root = scope()
    const inScope = active instanceof HTMLElement && active !== document.body
      && (root === document || (root as Element).contains(active))
    if (!inScope) {
      column = null
      const board = document.querySelector<HTMLElement>('[data-nav-region="board"]')
      const start = (root === document && board ? entryOf(board) : null) ?? controlsIn(root)[0]
      if (start) focusControl(start)
      return !!start
    }
    // A pane or a dialog that holds the focus only so that keys start in
    // the right place (see useModalDialog): the first move enters it.
    if (active.tagName === 'DIALOG' || !canFocus(active)) {
      column = null
      const start = controlsIn(active)[0] ?? controlsIn(root)[0]
      if (start) focusControl(start)
      return !!start
    }
    // A slider moved with the D-pad: the controller has no arrow keys of
    // its own to give it.
    if (source === 'pad' && active instanceof HTMLInputElement && active.type === 'range'
      && (dir === 'left' || dir === 'right')) {
      if (dir === 'right') active.stepUp()
      else active.stepDown()
      active.dispatchEvent(new Event('input', { bubbles: true }))
      active.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    }

    const from = boxOf(active)
    column = stickyColumn(from, dir, column)
    const region = regionOf(active)
    const pick = (list: HTMLElement[]) => neighbour(active, list.filter((el) => el !== active), dir, column)
    let target: HTMLElement | null = null
    if (region && root.contains(region)) {
      const inRegion = controlsIn(region)
      target = pick(inRegion)
      // The board reads like text: past the end of a row comes the next one.
      if (!target && region.hasAttribute('data-nav-wrap')) {
        const at = wrapIndex(inRegion.length, inRegion.indexOf(active), dir)
        if (at >= 0) target = inRegion[at]!
      }
    }
    if (!target) {
      const all = controlsIn(root)
      if (region && (dir === 'up' || dir === 'down')) {
        target = pick(inColumnsOf(boxOf(region), all.map(boxOf)).map((i) => all[i]!))
      }
      target ??= pick(all)
    }
    if (!target) return false
    if (dir === 'left' || dir === 'right') column = null
    focusControl(target)
    return true
  }

  function activate(): void {
    const el = document.activeElement
    if (!(el instanceof HTMLElement) || el === document.body) {
      move('down', 'pad')
      return
    }
    if (el instanceof HTMLSelectElement) {
      try { el.showPicker() } catch { /* not supported: the list stays shut */ }
      return
    }
    if (pressKey('Enter')) return
    // A text field has the focus already, which is all a press can do there.
    if (el instanceof HTMLTextAreaElement) return
    if (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'color', 'file'].includes(el.type)) return
    el.click()
  }

  /** What Escape does where the focus is; a dialog in front closes last. */
  function back(): void {
    const target = document.activeElement ?? document.body
    const escape = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, composed: true })
    target.dispatchEvent(escape)
    if (escape.defaultPrevented) return
    // A key event made up by script does not close a <dialog>; its cancel
    // event, which the dialog's own handling listens to, does.
    const dialog = topModal()
    if (dialog) dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
  }

  /** Opens the context menu of the focused control, as a right click would. */
  function menu(): void {
    const el = document.activeElement
    if (!(el instanceof HTMLElement) || el === document.body) return
    const r = el.getBoundingClientRect()
    el.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: Math.round(r.left + r.width / 2),
      clientY: Math.round(r.top + r.height / 2),
    }))
  }

  function scrollBy(dy: number, smooth: boolean): void {
    const root = topModal() ?? document.querySelector('[data-nav-region="board"]')
    const el = scrollerOf(document.activeElement && document.activeElement !== document.body ? document.activeElement : root)
    el.scrollBy({ top: dy, behavior: smooth ? 'smooth' : 'auto' })
  }

  function page(step: 1 | -1): void {
    const el = scrollerOf(document.activeElement ?? null)
    scrollBy(step * el.clientHeight * 0.8, true)
  }

  function cycleRegion(backwards: boolean): void {
    if (topModal()) return
    const regions = REGION_ORDER
      .map((name) => document.querySelector<HTMLElement>(`[data-nav-region="${name}"]`))
      .filter((el): el is HTMLElement => !!el && controlsIn(el).length > 0)
    const at = regions.indexOf(regionOf(document.activeElement) as HTMLElement)
    const next = regions[cycleIndex(regions.length, at, backwards)]
    const entry = next ? entryOf(next) : null
    if (entry) focusControl(entry)
  }

  // ── Keyboard ─────────────────────────────────────────────────────────────
  const KEY_DIR: Record<string, NavDirection> = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  }

  function onKeydown(e: KeyboardEvent): void {
    // A shortcut the user bound, or a control that handled the key itself.
    if (e.defaultPrevented || e.isComposing) return
    markInput(null)
    // F6 also leaves the menu bar; an open menu or list keeps it.
    const target = e.target instanceof Element ? e.target : null
    if (e.key === 'F6' && !e.ctrlKey && !e.altKey && !e.metaKey && !target?.closest('[data-menu-level], [data-owns-keys]')) {
      e.preventDefault()
      cycleRegion(e.shiftKey)
      return
    }
    if (inMenu(e.target)) return
    if (e.ctrlKey && !e.altKey && !e.shiftKey && (e.key === 'PageUp' || e.key === 'PageDown')) {
      if (topModal()) return
      e.preventDefault()
      appStore.stepTab(e.key === 'PageUp' ? -1 : 1)
      return
    }
    const dir = KEY_DIR[e.key]
    if (!dir || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
    if (target?.closest(OWN_ARROWS)) return
    if (target instanceof HTMLInputElement && target.type === 'radio') return
    if (move(dir, 'key')) e.preventDefault()
  }

  // ── Controller ───────────────────────────────────────────────────────────
  const repeaters = Object.fromEntries(DIRECTIONS.map((d) => [d, createRepeater()])) as Record<NavDirection, ReturnType<typeof createRepeater>>
  let was: boolean[] = []
  let frame = 0

  const canPoll = () => typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'

  function pads(): Gamepad[] {
    if (!canPoll()) return []
    return [...navigator.getGamepads()].filter((p): p is Gamepad => !!p && p.connected)
  }

  function poll(): void {
    frame = 0
    const list = pads()
    if (!list.length || !document.hasFocus() || document.hidden) {
      was = []
      return
    }
    // Several controllers count as one: the buttons of all of them.
    const down: boolean[] = []
    let lx = 0, ly = 0, ry = 0
    for (const pad of list) {
      pad.buttons.forEach((b, i) => { down[i] ||= b.pressed })
      if (Math.abs(pad.axes[0] ?? 0) > Math.abs(lx)) lx = pad.axes[0] ?? 0
      if (Math.abs(pad.axes[1] ?? 0) > Math.abs(ly)) ly = pad.axes[1] ?? 0
      if (Math.abs(pad.axes[3] ?? 0) > Math.abs(ry)) ry = pad.axes[3] ?? 0
    }
    const pressed = (i: number) => !!down[i] && !was[i]
    const now = performance.now()
    const stick = stickDirection(lx, ly)
    for (const dir of DIRECTIONS) {
      const held = !!down[PAD[dir]] || stick === dir
      if (repeaters[dir].tick(held, now)) {
        markInput('pad')
        move(dir, 'pad')
      }
    }
    const act = (i: number, run: () => void) => {
      if (!pressed(i)) return
      markInput('pad')
      run()
    }
    act(PAD.a, activate)
    act(PAD.b, back)
    act(PAD.x, menu)
    act(PAD.y, requestStopAll)
    act(PAD.lb, () => { if (!topModal()) appStore.stepTab(-1) })
    act(PAD.rb, () => { if (!topModal()) appStore.stepTab(1) })
    act(PAD.lt, () => page(-1))
    act(PAD.rt, () => page(1))
    act(PAD.view, () => appStore.toggleMultiSelectActive())
    act(PAD.menu, () => appStore.setActiveOverlay(appStore.activeOverlay === 'settings' ? null : 'settings'))
    if (Math.abs(ry) > 0.25) {
      scrollBy(ry * SCROLL_SPEED, false)
    }
    was = down
    frame = requestAnimationFrame(poll)
  }

  function startPolling(): void {
    if (!frame && pads().length && document.hasFocus()) frame = requestAnimationFrame(poll)
  }

  const onPointer = () => markInput(null)

  onMounted(() => {
    window.addEventListener('keydown', onKeydown)
    window.addEventListener('pointerdown', onPointer, true)
    if (canPoll()) {
      window.addEventListener('gamepadconnected', startPolling)
      window.addEventListener('focus', startPolling)
      startPolling()
    }
  })

  onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown)
    window.removeEventListener('pointerdown', onPointer, true)
    window.removeEventListener('gamepadconnected', startPolling)
    window.removeEventListener('focus', startPolling)
    if (frame) cancelAnimationFrame(frame)
    frame = 0
  })
}
