/**
 * Turning wheel input into sideways scrolling of the tab strip.
 *
 * A mouse wheel only scrolls up and down, so on the strip its steps are
 * turned into steps to the side. A trackpad scrolls sideways by itself; what
 * it sends is left to the browser, which scrolls the strip natively and
 * smoothly. Only its up-and-down movement is turned, one pixel for one pixel.
 */

/** The part of a `WheelEvent` this needs. */
export interface WheelLike {
  deltaX: number
  deltaY: number
  /** 0: pixels, 1: lines, 2: pages (`WheelEvent.DOM_DELTA_*`). */
  deltaMode: number
}

/** Pixels for one line of a wheel that counts in lines (Firefox, some mice). */
const LINE_PX = 40
/** Pixels for one page of a wheel that counts in pages. */
const PAGE_PX = 300
/**
 * A wheel notch arrives as a whole number of at least this many pixels; a
 * trackpad sends small and often fractional amounts.
 */
const NOTCH_MIN_PX = 50

/**
 * How far to scroll the strip sideways for this wheel event, and whether
 * smoothly; null when the browser should handle the event itself.
 */
export function wheelToTabScroll(e: WheelLike): { left: number; smooth: boolean } | null {
  // Mostly sideways: a trackpad or a tilting wheel, which scroll natively.
  if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return null
  if (e.deltaMode === 1) return { left: e.deltaY * LINE_PX, smooth: true }
  if (e.deltaMode === 2) return { left: Math.sign(e.deltaY) * PAGE_PX, smooth: true }
  const notch = Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= NOTCH_MIN_PX
  return { left: e.deltaY, smooth: notch }
}
