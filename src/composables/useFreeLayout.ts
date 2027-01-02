/**
 * Buttons that stay where they are put, and groups with a height of their own
 * (the `freePlacement` setting). The arithmetic is in `utils/freePlacement`;
 * this measures the buttons, puts them in their places and lets them be
 * dragged.
 *
 * The buttons stay children of their group in board order, which is also the
 * order the web UI shows them in. Their places are two CSS variables each, and
 * a third makes a button as high as the others in its row.
 */
import { onBeforeUnmount, reactive, ref, type Ref } from 'vue'
import type { BoardLayout } from '~/utils/boardLayout'
import { DRAG_TOLERANCE_PX } from '~/utils/dragClick'
import {
  nearestFree, normalizeGroupHeight, placeFree, readingOrder, rowHeights, snapSpot, stepSpot, type Spot,
} from '~/utils/freePlacement'

/** Section id of the strip above the groups, as in the page. */
const STRIP = 'orphans'
/** Edges closer than this (px) line up while dragging. Alt switches it off. */
const SNAP_PX = 10
/** A finger rests this long before it drags; before that it scrolls. */
const TOUCH_HOLD_MS = 120
/** A press this short that moved this little was an unsteady click. */
const CLICK_MS = 250
const CLICK_TRAVEL_PX = 24
/** Where the board begins to scroll while dragging, and how fast at most (px per frame). */
const SCROLL_ZONE_PX = 56
const SCROLL_STEP_PX = 18
/** One press of an arrow key, in rem. */
const KEY_STEP_REM = 2
/** More copies than this are not drawn under the pointer. */
const MOST_GHOSTS = 24
const STACK_STEP_PX = 8

export type MoveDirection = 'up' | 'down' | 'left' | 'right'

interface Box extends Spot {
  id: string
  w: number
  /** As it is drawn, which may be higher than its name needs. */
  h: number
  /** What its name needs. */
  own: number
}

/** A box as it has to fit: it takes the height of a row only where there is room. */
const bare = (box: Box): Box => ({ ...box, h: box.own })

/** A group, or the strip above them, as it is on the page now. */
interface Section {
  id: string
  body: HTMLElement
  width: number
  height: number
  gap: number
  boxes: Box[]
}

export interface FreeLayoutOptions {
  /** Buttons are placed by hand now. */
  active: Ref<boolean>
  /** The element all of this is in. A tab switch replaces it. */
  board: Ref<HTMLElement | null>
  scroll: Ref<HTMLElement | null>
  spotOf: (path: string) => Spot | undefined
  /** Height a group was given, in rem. */
  heightOf: (groupId: string) => number | undefined
  /** Buttons begin: 0 left, 0.5 in the middle, 1 right. */
  alignOf: (sectionId: string) => number
  setHeight: (groupId: string, height: number | undefined) => void
  /** Stores an arrangement; spots are in rem, by path. */
  place: (layout: BoardLayout, spots: Record<string, Spot>) => void
  canDrag: () => boolean
  /** What moves along with the button: the rest of the selection. */
  carriedWith: (path: string) => string[]
  /** The group whose header the pointer is over. */
  headAt: (e: PointerEvent) => string | null
  onDragStart: () => void
  /** `intoId` is the section the buttons went to, null when nothing moved. */
  onDragEnd: (intoId: string | null) => void
  /** The drag was a click after all. */
  onClick: (path: string, e: PointerEvent) => void
  /** Arranges the whole board again. */
  relayout: () => void
}

const px = (value: string) => Number.parseFloat(value) || 0
const remPx = () => px(getComputedStyle(document.documentElement).fontSize) || 16

/** Padding and border above and below, which `min-height` does not count. */
function edges(el: HTMLElement): number {
  const box = getComputedStyle(el)
  return px(box.paddingTop) + px(box.paddingBottom) + px(box.borderTopWidth) + px(box.borderBottomWidth)
}

/** How far a point is from a box; 0 inside. */
function distance(x: number, y: number, r: DOMRect): number {
  return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom))
}

export function useFreeLayout(opts: FreeLayoutOptions) {
  /** The buttons under the pointer: their places are drawn faint. */
  const dragging = reactive(new Set<string>())
  /** The group whose height is being dragged. */
  const resizing = ref<string | null>(null)
  let preview: { id: string; height: number | undefined } | null = null
  let endDrag: ((keep: boolean) => void) | null = null
  let endResize: (() => void) | null = null

  const buttonsIn = (body: HTMLElement) => [...body.querySelectorAll<HTMLElement>(':scope > .Soundbtn')]
  const bodies = () => [...(opts.board.value?.querySelectorAll<HTMLElement>('.sound-section-body') ?? [])]

  function setVar(el: HTMLElement, name: string, value: string) {
    if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value)
  }

  /** Every section with its buttons where they belong now. Leaves the page as it was. */
  function measure(): Section[] {
    // How high a button is by itself shows only without the height of its row.
    const raised = bodies().flatMap(buttonsIn).flatMap((el) => {
      const height = el.style.getPropertyValue('--free-row')
      return height ? [{ el, height }] : []
    })
    for (const { el } of raised) el.style.removeProperty('--free-row')
    const sections = read()
    for (const { el, height } of raised) el.style.setProperty('--free-row', height)
    return sections
  }

  function read(): Section[] {
    const rem = remPx()
    return bodies().map((body) => {
      const id = body.dataset.sectionId!
      const width = body.clientWidth
      const gap = px(getComputedStyle(body).columnGap)
      const items = buttonsIn(body).map((el) => {
        const spot = opts.spotOf(el.dataset.soundPath!)
        const size = el.getBoundingClientRect()
        // The rounded offsetWidth would let buttons with fractions of a pixel collide.
        const plain = Math.abs(size.width - el.offsetWidth) < 1 && Math.abs(size.height - el.offsetHeight) < 1
        return {
          id: el.dataset.soundPath!,
          w: plain ? size.width : el.offsetWidth,
          h: plain ? size.height : el.offsetHeight,
          spot: spot && { x: spot.x * rem, y: spot.y * rem },
        }
      })
      const { spots, heights, height } = placeFree(items, width, gap, opts.alignOf(id))
      const given = preview?.id === id ? preview.height : opts.heightOf(id)
      return {
        id,
        body,
        width,
        gap,
        height: Math.max(height, (given ?? 0) * rem),
        boxes: items.map((item) => ({
          id: item.id, w: item.w, h: heights.get(item.id)!, own: item.h, ...spots.get(item.id)!,
        })),
      }
    })
  }

  /** Puts every button in its place and gives the groups their height. */
  function arrange() {
    if (!opts.active.value) return
    for (const section of measure()) {
      setVar(section.body, '--free-height', `${section.height}px`)
      const places = new Map(section.boxes.map((b) => [b.id, b]))
      for (const el of buttonsIn(section.body)) {
        const box = places.get(el.dataset.soundPath!)!
        setVar(el, '--free-x', `${box.x}px`)
        setVar(el, '--free-y', `${box.y}px`)
        if (box.h > box.own) setVar(el, '--free-row', `${box.h - edges(el)}px`)
        else el.style.removeProperty('--free-row')
      }
    }
  }

  /**
   * Stores the sections as they are on the screen, with the buttons in
   * `moved` at their new places in `target`. What was still lining up by
   * itself in the sections concerned stays where it is from now on.
   */
  function commit(sections: Section[], target: Section, moved: Box[]) {
    const gone = new Set(moved.map((b) => b.id))
    const rem = remPx()
    const spots: Record<string, Spot> = {}
    const layout: BoardLayout = { orphans: [], groups: [] }
    for (const section of sections) {
      const stay = section.boxes.filter((b) => !gone.has(b.id))
      const boxes = section === target ? [...stay, ...moved] : stay
      if (section === target || stay.length < section.boxes.length) {
        for (const b of boxes) spots[b.id] = { x: b.x / rem, y: b.y / rem }
      }
      const paths = section === target ? readingOrder(boxes) : boxes.map((b) => b.id)
      if (section.id === STRIP) layout.orphans = paths
      else layout.groups.push({ id: section.id, paths })
    }
    opts.place(layout, spots)
  }

  /** The places of the dragged button and what it carries when the button wants to be at `wish`. */
  function placesFor(target: Section, lead: Box, wish: Spot, carried: { box: Box; offset: Spot }[], snap: boolean): Box[] {
    const moving = new Set([lead.id, ...carried.map((c) => c.box.id)])
    const taken: Box[] = target.boxes.filter((b) => !moving.has(b.id))
    const size = bare(lead)
    const want = snap ? snapSpot(wish, size, taken, target.gap, SNAP_PX) : wish
    const first = { ...size, ...nearestFree(want, size, taken, target.width, target.gap) }
    const out = [first]
    for (const { box, offset } of carried) {
      const next = { x: first.x + offset.x, y: first.y + offset.y }
      out.push({ ...bare(box), ...nearestFree(next, bare(box), [...taken, ...out], target.width, target.gap) })
    }
    const heights = rowHeights([...taken.map(bare), ...out], target.gap)
    return out.map((box) => ({ ...box, h: heights.get(box.id)! }))
  }

  // ── Dragging a button ────────────────────────────────────────────────────
  /** Call for every press on the board. */
  function onPointerDown(e: PointerEvent) {
    if (!opts.active.value || e.button !== 0 || !e.isPrimary || endDrag || !opts.canDrag()) return
    const button = e.target instanceof Element ? e.target.closest<HTMLElement>('.Soundbtn') : null
    const path = button?.dataset.soundPath
    if (!button || !path) return
    const scroll = opts.scroll.value
    const startedAt = performance.now()
    const start = { x: e.clientX, y: e.clientY }
    let pointer = e
    let started = false
    let armed = e.pointerType !== 'touch'
    let travel = 0
    let frame = 0
    let sections: Section[] = []
    let lead: Box | null = null
    let carried: { box: Box; offset: Spot }[] = []
    let grab: Spot = { x: 0, y: 0 }
    let goal: { section: Section; boxes: Box[] } | null = null
    let ghosts: HTMLElement[] = []
    let slots: HTMLElement[] = []
    const holdTimer = armed ? 0 : window.setTimeout(() => { armed = true }, TOUCH_HOLD_MS)

    const begin = () => {
      sections = measure()
      const home = sections.find((s) => s.boxes.some((b) => b.id === path))
      if (!home) return finish(false)
      started = true
      lead = home.boxes.find((b) => b.id === path)!
      const rest = opts.carriedWith(path)
      carried = rest.flatMap((id, i) => {
        const box = sections.flatMap((s) => s.boxes).find((b) => b.id === id)
        if (!box) return []
        const near = home.boxes.includes(box)
        // From another group: fanned out behind the button.
        const d = (i + 1) * STACK_STEP_PX
        return [{ box, offset: near ? { x: box.x - lead!.x, y: box.y - lead!.y } : { x: d, y: d } }]
      })
      const rect = button.getBoundingClientRect()
      grab = { x: start.x - rect.left, y: start.y - rect.top }
      ghosts = [{ box: lead, offset: { x: 0, y: 0 } }, ...carried].slice(0, MOST_GHOSTS).flatMap(({ box, offset }, i) => {
        const source = opts.board.value?.querySelector<HTMLElement>(`.Soundbtn[data-sound-path="${CSS.escape(box.id)}"]`)
        if (!source) return []
        const copy = source.cloneNode(true) as HTMLElement
        copy.classList.add('sortable-fallback')
        copy.setAttribute('aria-hidden', 'true')
        copy.removeAttribute('data-nav-item')
        Object.assign(copy.style, {
          position: 'fixed',
          left: `${rect.left + offset.x}px`,
          top: `${rect.top + offset.y}px`,
          width: `${box.w}px`,
          height: `${box.h}px`,
          // The limit of the style sheet leaves out padding and border, this width does not.
          maxWidth: 'none',
          margin: '0',
          boxSizing: 'border-box',
          pointerEvents: 'none',
          transition: 'none',
          zIndex: String(99999 - i),
        })
        document.body.append(copy)
        return [copy]
      })
      slots = [lead, ...carried.map((c) => c.box)].map(() => {
        const slot = document.createElement('div')
        slot.className = 'sound-free-slot'
        slot.hidden = true
        opts.board.value?.append(slot)
        return slot
      })
      for (const box of [lead, ...carried.map((c) => c.box)]) dragging.add(box.id)
      opts.onDragStart()
      frame = requestAnimationFrame(tick)
    }

    const sectionUnder = (): Section | undefined => {
      const head = opts.headAt(pointer)
      if (head) return sections.find((s) => s.id === head)
      let best: Section | undefined
      let least = Number.POSITIVE_INFINITY
      for (const section of sections) {
        // Folded: only its header takes sounds.
        if (section.body.closest('[inert]')) continue
        const area = section.body.closest('.sound-group') ?? section.body
        const far = distance(pointer.clientX, pointer.clientY, area.getBoundingClientRect())
        if (far < least) {
          least = far
          best = section
        }
      }
      return best
    }

    const follow = () => {
      for (const copy of ghosts) {
        copy.style.transform = `translate(${pointer.clientX - start.x}px, ${pointer.clientY - start.y}px)`
      }
      const section = sectionUnder()
      if (!section || !lead) return
      const body = section.body.getBoundingClientRect()
      const wish = opts.headAt(pointer)
        ? { x: 0, y: 0 }
        : { x: pointer.clientX - grab.x - body.left, y: pointer.clientY - grab.y - body.top }
      goal = { section, boxes: placesFor(section, lead, wish, carried, !pointer.altKey) }
      const board = opts.board.value!.getBoundingClientRect()
      const folded = !!section.body.closest('[inert]')
      goal.boxes.forEach((box, i) => {
        const slot = slots[i]!
        slot.hidden = folded
        slot.style.width = `${box.w}px`
        slot.style.height = `${box.h}px`
        slot.style.transform = `translate(${body.left - board.left + box.x}px, ${body.top - board.top + box.y}px)`
      })
    }

    let at = ''
    /** Once per frame: the board may also move under a resting pointer (scrolling, a group that opens). */
    const tick = () => {
      frame = requestAnimationFrame(tick)
      if (scroll) {
        const view = scroll.getBoundingClientRect()
        const up = view.top + SCROLL_ZONE_PX - pointer.clientY
        const down = pointer.clientY - (view.bottom - SCROLL_ZONE_PX)
        const into = Math.min(1, Math.max(up, down) / SCROLL_ZONE_PX)
        if (into > 0) scroll.scrollTop += Math.ceil(into * SCROLL_STEP_PX) * (up > down ? -1 : 1)
      }
      const now = [pointer.clientX, pointer.clientY, pointer.altKey, scroll?.scrollTop,
        ...sections.map((s) => s.body.getBoundingClientRect().top)].join()
      if (now === at) return
      at = now
      follow()
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      pointer = ev
      travel = Math.max(travel, Math.hypot(ev.clientX - start.x, ev.clientY - start.y))
      if (started || travel < DRAG_TOLERANCE_PX) return
      if (armed) begin()
      else finish(false)
    }
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      pointer = ev
      if (started) follow()
      finish(true)
    }
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId === e.pointerId) finish(false)
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !started) return
      ev.preventDefault()
      ev.stopPropagation()
      finish(false)
    }
    const onBlur = () => finish(false)
    // The pointer passes over names, which would be selected like text.
    const onSelect = (ev: Event) => ev.preventDefault()
    // A finger that drags must not scroll the board as well.
    const onTouchMove = (ev: TouchEvent) => {
      if (armed && ev.cancelable) ev.preventDefault()
    }

    const finish = (keep: boolean) => {
      if (!endDrag) return
      endDrag = null
      clearTimeout(holdTimer)
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('selectstart', onSelect)
      button.removeEventListener('touchmove', onTouchMove)
      if (!started) return
      for (const el of [...ghosts, ...slots]) el.remove()
      dragging.clear()
      const clicked = keep && travel <= CLICK_TRAVEL_PX && performance.now() - startedAt <= CLICK_MS
      const dropped = keep && !clicked ? goal : null
      // First: the group it went into may have been open for the drag only.
      opts.onDragEnd(dropped?.section.id ?? null)
      if (clicked) opts.onClick(path, pointer)
      else if (dropped) commit(sections, dropped.section, dropped.boxes)
    }

    endDrag = finish
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('selectstart', onSelect)
    button.addEventListener('touchmove', onTouchMove, { passive: false })
  }

  /** Gives up a drag, for example because the tab changes. */
  function cancel() {
    endDrag?.(false)
    endResize?.()
  }

  // ── Moving a button with the keys ────────────────────────────────────────
  /** One step; at the edge of a group into the next one. False when there is nowhere to go. */
  function step(path: string, dir: MoveDirection): boolean {
    const sections = measure()
    const index = sections.findIndex((s) => s.boxes.some((b) => b.id === path))
    const home = sections[index]
    const box = home?.boxes.find((b) => b.id === path)
    if (!home || !box) return false
    const open = (s: Section) => !s.body.closest('[inert]')
    const others = home.boxes.filter((b) => b.id !== path)
    const atBottom = box.y + box.h >= home.height - 1

    let target = home
    let spot: Spot | null = null
    const next = dir === 'down' && atBottom ? sections.slice(index + 1).find(open) : undefined
    if (!next) spot = stepSpot(box, dir, bare(box), others, home.width, home.gap, KEY_STEP_REM * remPx())
    if (!spot) {
      const to = next ?? (dir === 'up' ? sections.slice(0, index).reverse().find(open) : undefined)
      if (!to) return false
      target = to
      const y = dir === 'up' ? Math.max(0, to.height - box.own) : 0
      spot = nearestFree({ x: box.x, y }, bare(box), to.boxes, to.width, to.gap)
    }
    commit(sections, target, [{ ...box, ...spot }])
    return true
  }

  // ── Dragging the bottom edge ─────────────────────────────────────────────
  /** The height of a group that is exactly as high as its buttons, in px. */
  function contentHeight(id: string): number {
    const section = measure().find((s) => s.id === id)
    return Math.max(0, ...(section?.boxes ?? []).map((b) => b.y + b.h))
  }

  function startResize(id: string, e: PointerEvent) {
    if (e.button !== 0 || endResize) return
    const handle = e.currentTarget as HTMLElement
    const body = handle.closest('.sound-group')?.querySelector<HTMLElement>('.sound-group__body')
    if (!body) return
    e.preventDefault()
    e.stopPropagation()
    handle.focus({ preventScroll: true })
    handle.setPointerCapture(e.pointerId)
    const edge = body.getBoundingClientRect().bottom - e.clientY
    const least = contentHeight(id)
    const rem = remPx()
    let moved = false

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientY - e.clientY) < 4) return
      moved = true
      resizing.value = id
      const height = ev.clientY + edge - body.getBoundingClientRect().top
      // As high as the buttons, or nearly: that is what "automatic" is.
      preview = { id, height: height <= least + SNAP_PX ? undefined : normalizeGroupHeight(height / rem) }
      opts.relayout()
    }
    const finish = (keep: boolean) => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId)
      endResize = null
      resizing.value = null
      const wanted = preview
      preview = null
      if (keep && wanted && wanted.height !== opts.heightOf(id)) opts.setHeight(id, wanted.height)
      else if (wanted) opts.relayout()
    }
    const onUp = () => finish(true)
    const onCancel = () => finish(false)
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.preventDefault()
      ev.stopPropagation()
      finish(false)
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    endResize = () => finish(false)
  }

  function resetHeight(id: string) {
    if (opts.heightOf(id) != null) opts.setHeight(id, undefined)
  }

  function onResizeKey(id: string, e: KeyboardEvent) {
    if (!['ArrowUp', 'ArrowDown', 'Home'].includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Home') {
      resetHeight(id)
      return
    }
    const rem = remPx()
    const least = contentHeight(id) / rem
    const now = Math.max(least, opts.heightOf(id) ?? 0)
    const height = now + (e.key === 'ArrowDown' ? KEY_STEP_REM : -KEY_STEP_REM)
    if (height <= least) resetHeight(id)
    else opts.setHeight(id, normalizeGroupHeight(height))
  }

  onBeforeUnmount(cancel)

  return { dragging, resizing, arrange, onPointerDown, cancel, step, startResize, onResizeKey, resetHeight }
}
