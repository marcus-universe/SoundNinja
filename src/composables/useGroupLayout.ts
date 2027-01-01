/**
 * Places the group cards of the board side by side (see `utils/groupPacking`)
 * and lets their widths be dragged.
 *
 * The cards stay plain children of one element in board order: dragging a
 * group reads its place from the DOM, and so does saving the layout. They are
 * positioned from here with inline styles. While no group has a width of its
 * own, or the board is too narrow for two columns, nothing is positioned and
 * the cards stack in the normal flow.
 */
import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import {
  ANY_GROUP_WIDTH,
  GROUP_COLUMNS,
  GROUP_WIDTHS,
  minimumSpan,
  packGroups,
  snapGroupWidth,
  stepGroupWidth,
} from '~/utils/groupPacking'

export interface GroupLayoutOptions {
  /** The element the cards are children of. A tab switch replaces it. */
  outer: Ref<HTMLElement | null>
  /** Width in columns a group was given, or undefined. */
  widthOf: (id: string) => number | undefined
  /** Whether the group is folded up. */
  foldedOf: (id: string) => boolean
  /** Stores a new width; undefined gives the group back to the layout. */
  setWidth: (id: string, width: number | undefined) => void
  /** Puts the buttons inside the cards in place. Called before heights are measured. */
  arrange?: () => void
  /** Any number of columns will do, not only the usual fractions. */
  anyWidth?: () => boolean
}

const PACKED = 'sound-groups-outer--packed'
const SLIDING = 'sound-groups-outer--sliding'
/** A little longer than the transition in `_board.scss`. */
const SLIDE_MS = 260
const FOLD_MS = 220
/** Pointer travel (px) before a press on the edge changes the width. */
const RESIZE_SLOP_PX = 4

const px = (value: string) => Number.parseFloat(value) || 0

export function useGroupLayout(opts: GroupLayoutOptions) {
  /** Columns each group covers now, for the width handle. */
  const spans = ref<Record<string, number>>({})
  /** The groups stand side by side, or could: the width handles have a use. */
  const roomForColumns = ref(false)
  /** The group whose edge is being dragged. */
  const resizing = ref<string | null>(null)

  let preview: { id: string; width: number } | null = null
  let minSpan = GROUP_COLUMNS
  let frame = 0
  let slideTimer: ReturnType<typeof setTimeout> | undefined
  let endResize: (() => void) | null = null

  const cardsIn = (outer: HTMLElement) => ([...outer.children] as HTMLElement[])
    .filter((el) => !!el.dataset.sepId && el.style.display !== 'none')

  const widths = () => (opts.anyWidth?.() ? ANY_GROUP_WIDTH : GROUP_WIDTHS)
  const widthOf = (id: string) => (preview?.id === id ? preview.width : opts.widthOf(id))

  /** The card's height once a fold in progress has finished. */
  function restingHeight(card: HTMLElement): number {
    const fold = card.querySelector<HTMLElement>('.sound-group__fold')
    const body = card.querySelector<HTMLElement>('.sound-group__body')
    if (!fold || !body) return card.offsetHeight
    return card.offsetHeight - fold.offsetHeight + (opts.foldedOf(card.dataset.sepId!) ? 0 : body.offsetHeight)
  }

  function setStyle(el: HTMLElement, name: string, value: string) {
    if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value)
  }

  /** Whether the cards were positioned until now. */
  function release(outer: HTMLElement): boolean {
    if (!outer.classList.contains(PACKED)) return false
    outer.classList.remove(PACKED)
    outer.style.removeProperty('height')
    for (const card of [...outer.children] as HTMLElement[]) {
      for (const name of ['--col', '--span', 'top']) card.style.removeProperty(name)
    }
    return true
  }

  function measureRoom(outer: HTMLElement, card: HTMLElement, gap: number) {
    const root = getComputedStyle(document.documentElement)
    const raw = root.getPropertyValue('--btn_width').trim()
    const button = raw.endsWith('px') ? px(raw) : px(raw || '17.6rem') * px(root.fontSize)
    const box = getComputedStyle(card)
    const frameWidth = px(box.paddingLeft) + px(box.paddingRight) + px(box.borderLeftWidth) + px(box.borderRightWidth)
    minSpan = minimumSpan(outer.clientWidth, button + frameWidth, gap)
  }

  /** Puts every card in its place. Reads and writes the layout at once, so nothing is painted in between. */
  function relayout() {
    opts.arrange?.()
    const outer = opts.outer.value
    if (!outer) return
    const cards = cardsIn(outer)
    if (!cards.length || !outer.clientWidth) return
    const gap = px(getComputedStyle(outer).rowGap)
    measureRoom(outer, cards[0]!, gap)
    roomForColumns.value = minSpan < GROUP_COLUMNS

    const ids = cards.map((el) => el.dataset.sepId!)
    const shared = roomForColumns.value && ids.some((id) => (widthOf(id) ?? GROUP_COLUMNS) < GROUP_COLUMNS)
    if (!shared) {
      if (release(outer)) opts.arrange?.()
      spans.value = Object.fromEntries(ids.map((id) => [id, GROUP_COLUMNS]))
      return
    }
    if (!outer.classList.contains(PACKED)) {
      outer.classList.add(PACKED)
      opts.arrange?.()
    }

    // A group's height depends on its width, and the width of the groups
    // after it on that height. Each round settles at least one more group;
    // in practice two or three are enough.
    let result = null as ReturnType<typeof packGroups> | null
    for (let round = 0; round <= cards.length + 1; round++) {
      result = packGroups(
        cards.map((el, i) => ({ id: ids[i]!, width: widthOf(ids[i]!), height: restingHeight(el) })),
        gap,
        minSpan,
      )
      let changed = false
      result.groups.forEach((g, i) => {
        const card = cards[i]!
        if (card.style.getPropertyValue('--span') !== String(g.span)) changed = true
        setStyle(card, '--span', String(g.span))
        setStyle(card, '--col', String(g.start))
      })
      if (!changed) break
      opts.arrange?.()
    }
    result!.groups.forEach((g, i) => setStyle(cards[i]!, 'top', `${g.top}px`))
    setStyle(outer, 'height', `${result!.height}px`)
    spans.value = Object.fromEntries(result!.groups.map((g) => [g.id, g.span]))
  }

  function queue() {
    frame ||= requestAnimationFrame(() => {
      frame = 0
      relayout()
    })
  }

  /** Lets the cards slide to their next places instead of jumping there. */
  function slide() {
    const outer = opts.outer.value
    if (!outer) return
    outer.classList.add(SLIDING)
    clearTimeout(slideTimer)
    slideTimer = setTimeout(() => outer.classList.remove(SLIDING), SLIDE_MS)
  }

  // ── Folding ──────────────────────────────────────────────────────────────
  /** Which groups were folded at the last look. */
  const folded = new Map<string, boolean>()

  /** Plays the folding of every group that changed since the last call. */
  function playFolds() {
    const outer = opts.outer.value
    if (!outer) return
    const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const card of cardsIn(outer)) {
      const id = card.dataset.sepId!
      const now = opts.foldedOf(id)
      const before = folded.get(id)
      folded.set(id, now)
      if (before == null || before === now || !animate) continue
      const fold = card.querySelector<HTMLElement>('.sound-group__fold')
      const clip = card.querySelector<HTMLElement>('.sound-group__clip')
      const body = card.querySelector<HTMLElement>('.sound-group__body')
      if (!fold || !clip || !body) continue
      const full = `${body.offsetHeight}px`
      const timing = { duration: FOLD_MS, easing: 'ease' }
      fold.animate(
        { height: now ? [full, '0px'] : ['0px', full], overflow: ['hidden', 'hidden'] },
        timing,
      )
      if (now) clip.animate({ visibility: ['visible', 'hidden'] }, timing)
    }
  }

  // ── Dragging the right edge ──────────────────────────────────────────────
  function startResize(id: string, e: PointerEvent) {
    if (e.button !== 0 || endResize) return
    const handle = e.currentTarget as HTMLElement
    const card = handle.closest<HTMLElement>('.sound-group')
    const outer = opts.outer.value
    if (!card || !outer) return
    e.preventDefault()
    e.stopPropagation()
    handle.focus({ preventScroll: true })
    handle.setPointerCapture(e.pointerId)
    const left = card.getBoundingClientRect().left
    const startX = e.clientX
    const edge = card.getBoundingClientRect().right - startX
    const gap = px(getComputedStyle(outer).rowGap)
    let moved = false

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - startX) < RESIZE_SLOP_PX) return
      moved = true
      resizing.value = id
      const width = snapGroupWidth(ev.clientX + edge - left, outer.clientWidth, gap, minSpan, widths())
      if (preview?.width === width) return
      preview = { id, width }
      slide()
      relayout()
    }
    const finish = (keep: boolean) => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId)
      endResize = null
      resizing.value = null
      const width = preview?.width
      preview = null
      if (keep && width != null && width !== opts.widthOf(id)) opts.setWidth(id, width)
      else if (width != null) relayout()
    }
    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.preventDefault()
      ev.stopPropagation()
      slide()
      finish(false)
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    endResize = () => finish(false)
  }

  function onResizeKey(id: string, e: KeyboardEvent) {
    const now = spans.value[id] ?? GROUP_COLUMNS
    let width: number | undefined
    if (e.key === 'ArrowLeft') width = stepGroupWidth(now, -1, minSpan, widths())
    else if (e.key === 'ArrowRight') width = stepGroupWidth(now, 1, minSpan, widths())
    else if (e.key === 'Home') width = widths().find((w) => w >= minSpan) ?? GROUP_COLUMNS
    else if (e.key === 'End') width = GROUP_COLUMNS
    else return
    e.preventDefault()
    e.stopPropagation()
    if (width === opts.widthOf(id)) return
    slide()
    opts.setWidth(id, width)
  }

  function resetWidth(id: string) {
    if (opts.widthOf(id) == null) return
    slide()
    opts.setWidth(id, undefined)
  }

  // ── Following the board ──────────────────────────────────────────────────
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(queue)

  /** Watches the cards on screen now. Call after the list of groups changed. */
  function observe() {
    observer?.disconnect()
    const outer = opts.outer.value
    if (!outer) return
    observer?.observe(outer)
    for (const card of [...outer.children]) observer?.observe(card)
    // Placed by hand, a button that grows does not move the others by itself.
    if (!opts.anyWidth?.()) return
    for (const button of outer.parentElement?.querySelectorAll('.Soundbtn') ?? []) observer?.observe(button)
  }

  watch(opts.outer, () => {
    endResize?.()
    folded.clear()
    playFolds()
    observe()
    relayout()
  }, { flush: 'post' })

  onBeforeUnmount(() => {
    endResize?.()
    observer?.disconnect()
    if (frame) cancelAnimationFrame(frame)
    clearTimeout(slideTimer)
  })

  return { spans, roomForColumns, resizing, relayout, observe, playFolds, slide, startResize, onResizeKey, resetWidth }
}
