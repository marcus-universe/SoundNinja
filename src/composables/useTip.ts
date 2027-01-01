/**
 * A short text that floats next to a control: the tooltips of icon buttons
 * (`QuickInfo.vue`) and the "i" hints of the settings (`SettingsTipLabel.vue`).
 *
 * It shows while the mouse is over the control, while the keyboard focus is on
 * it, and after a long press on a touch screen; a toggletip also on a click.
 * Escape hides it without moving the focus, and the mouse can move onto the
 * text without it going away (WCAG 1.4.13). The tip is teleported to
 * `overlayHost()` and placed by script, so no scrolling box can cut it off.
 *
 * Built without `popover="hint"`, `interestfor` and anchor positioning: none
 * of them is available in all three web views (see AGENTS.md).
 */
import type { Ref } from 'vue'

export type TipSide = 'above' | 'below' | 'left' | 'right'

export interface TipOptions {
  /** Where the tip goes; above and below swap when there is no room. */
  side: () => TipSide
  /** No tip at all, for tips the user switched off. */
  disabled?: () => boolean
  /** Also opens on a click or tap of the control (a toggletip). */
  toggle?: boolean
}

/** Gap between control and tip, and the least distance from the window's edge. */
const GAP = 8
const EDGE = 8
/** How long a touch has to rest on the control. */
const LONG_PRESS_MS = 500
/** A finger that moves further is scrolling, not pressing. */
const PRESS_SLOP_PX = 10
/** Time for the mouse to cross from the control onto the tip. */
const LEAVE_GRACE_MS = 120

export function useTip(root: Ref<HTMLElement | null>, tip: Ref<HTMLElement | null>, options: TipOptions) {
  const open = ref(false)
  const style = ref<Record<string, string>>({})

  let leaveTimer: ReturnType<typeof setTimeout> | null = null
  let pressTimer: ReturnType<typeof setTimeout> | null = null
  let pressStart: { x: number; y: number } | null = null
  /** The tip came from a long press: the click that ends the press must not act. */
  let swallowClick = false

  function clearLeave() {
    if (leaveTimer) clearTimeout(leaveTimer)
    leaveTimer = null
  }

  function clearPress() {
    if (pressTimer) clearTimeout(pressTimer)
    pressTimer = null
    pressStart = null
  }

  function place() {
    const anchor = root.value
    const el = tip.value
    if (!anchor || !el) return
    const a = anchor.getBoundingClientRect()
    const w = el.offsetWidth
    const h = el.offsetHeight
    const vw = window.innerWidth
    const vh = window.innerHeight
    let side = options.side()
    if (side === 'above' && a.top - GAP - h < EDGE && a.bottom + GAP + h <= vh - EDGE) side = 'below'
    else if (side === 'below' && a.bottom + GAP + h > vh - EDGE && a.top - GAP - h >= EDGE) side = 'above'
    else if (side === 'right' && a.right + GAP + w > vw - EDGE) side = 'left'
    else if (side === 'left' && a.left - GAP - w < EDGE) side = 'right'

    let left: number
    let top: number
    if (side === 'left' || side === 'right') {
      left = side === 'right' ? a.right + GAP : a.left - GAP - w
      top = a.top + a.height / 2 - h / 2
    } else {
      left = a.left + a.width / 2 - w / 2
      top = side === 'below' ? a.bottom + GAP : a.top - GAP - h
    }
    left = Math.min(Math.max(EDGE, left), Math.max(EDGE, vw - w - EDGE))
    top = Math.min(Math.max(EDGE, top), Math.max(EDGE, vh - h - EDGE))
    style.value = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` }
  }

  function show() {
    clearLeave()
    if (options.disabled?.() || open.value) return
    open.value = true
    // Measured once it is laid out with its text.
    nextTick(place)
  }

  function hide() {
    clearLeave()
    clearPress()
    open.value = false
  }

  function hideSoon() {
    clearLeave()
    leaveTimer = setTimeout(hide, LEAVE_GRACE_MS)
  }

  // ── on the control ──

  function onPointerEnter(e: PointerEvent) {
    if (e.pointerType !== 'touch') show()
  }

  function onPointerLeave(e: PointerEvent) {
    if (e.pointerType !== 'touch') hideSoon()
  }

  function onPointerDown(e: PointerEvent) {
    if (e.pointerType !== 'touch' || options.toggle) return
    clearPress()
    pressStart = { x: e.clientX, y: e.clientY }
    pressTimer = setTimeout(() => {
      pressTimer = null
      swallowClick = true
      show()
    }, LONG_PRESS_MS)
  }

  function onPointerMove(e: PointerEvent) {
    if (!pressStart) return
    if (Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > PRESS_SLOP_PX) clearPress()
  }

  function onPointerEnd() {
    clearPress()
  }

  function onClick(e: MouseEvent) {
    if (swallowClick) {
      swallowClick = false
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (options.toggle) show()
  }

  /** A long press also asks for the system's context menu. */
  function onContextMenu(e: Event) {
    if (pressTimer || swallowClick) e.preventDefault()
  }

  function onFocusIn(e: FocusEvent) {
    // Only for the keyboard: a click focuses the control too, and the mouse
    // already shows the tip while it is over it.
    if (e.target instanceof Element && e.target.matches(':focus-visible')) show()
  }

  function onFocusOut(e: FocusEvent) {
    const next = e.relatedTarget
    if (next instanceof Node && root.value?.contains(next)) return
    hide()
  }

  // ── on the tip ──

  function onTipEnter() {
    clearLeave()
  }

  function onTipLeave() {
    hideSoon()
  }

  // ── while it shows ──

  function onWindowKey(e: KeyboardEvent) {
    if (e.key !== 'Escape') return
    // Hides the tip and nothing else: the dialog behind it stays open.
    e.preventDefault()
    e.stopPropagation()
    hide()
  }

  function onWindowPointerDown(e: PointerEvent) {
    const target = e.target
    if (!(target instanceof Node)) return
    if (root.value?.contains(target) || tip.value?.contains(target)) return
    hide()
  }

  watch(open, (isOpen) => {
    if (isOpen) {
      window.addEventListener('keydown', onWindowKey, true)
      window.addEventListener('pointerdown', onWindowPointerDown, true)
      window.addEventListener('scroll', hide, true)
      window.addEventListener('resize', hide)
    } else {
      window.removeEventListener('keydown', onWindowKey, true)
      window.removeEventListener('pointerdown', onWindowPointerDown, true)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  })

  // A button that changes what it does gets another text while its tip shows.
  watch([open, tip], ([isOpen, el], _, onCleanup) => {
    if (!isOpen || !el) return
    const sizes = new ResizeObserver(place)
    sizes.observe(el)
    onCleanup(() => sizes.disconnect())
  }, { flush: 'post' })

  onBeforeUnmount(hide)

  return {
    open,
    style,
    show,
    hide,
    /** Bind on the element that holds the control. */
    rootEvents: {
      pointerenter: onPointerEnter,
      pointerleave: onPointerLeave,
      pointerdown: onPointerDown,
      pointermove: onPointerMove,
      pointerup: onPointerEnd,
      pointercancel: onPointerEnd,
      click: onClick,
      contextmenu: onContextMenu,
      focusin: onFocusIn,
      focusout: onFocusOut,
    },
    /** Bind on the tip. */
    tipEvents: {
      pointerenter: onTipEnter,
      pointerleave: onTipLeave,
    },
  }
}

const NAMED_CONTROL = 'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"]), [role="button"]'

/**
 * Ties the tip to the control it explains, for screen readers. An icon button
 * without a name of its own is named by the tip; a control with a different
 * name is described by it; a tip that repeats the name is left out, so it is
 * not read twice. Attributes the author set are left alone.
 * Returns a function that takes back what it set.
 */
export function linkTip(root: HTMLElement, tipId: string, text: string): () => void {
  const control = root.matches(NAMED_CONTROL) ? root : root.querySelector<HTMLElement>(NAMED_CONTROL)
  if (!control || control.hasAttribute('aria-labelledby') || control.hasAttribute('aria-describedby')) return () => {}
  const plain = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase()
  const name = plain(control.getAttribute('aria-label')) || plain(control.textContent) || plain(control.getAttribute('title'))
  let attr: string | null = null
  if (!name) attr = 'aria-labelledby'
  else if (name !== plain(text)) attr = 'aria-describedby'
  if (!attr) return () => {}
  control.setAttribute(attr, tipId)
  const set = attr
  return () => {
    if (control.getAttribute(set) === tipId) control.removeAttribute(set)
  }
}
