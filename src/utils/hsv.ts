/**
 * Hex ↔ HSV for the colour picker (`ColorField.vue`). Its square is
 * saturation from left to right and brightness from bottom to top, which is
 * HSV, not the HSL of `hue.ts`.
 */
import { parseHexColor } from '~/utils/hue'

/** Hue in degrees (0 to 360), saturation and value from 0 to 1. */
export type Hsv = { h: number; s: number; v: number }

function hex2(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')
}

/**
 * `#rrggbb` in lower case for any hex colour `parseHexColor` reads (alpha is
 * dropped), or null. Takes what people type: `0af`, `#00AAFF`, ` #0af `.
 */
export function normalizeHex(input: string | null | undefined): string | null {
  const c = parseHexColor(input)
  return c ? `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}` : null
}

/** The colour as HSV, or null when it is not a hex colour. A grey keeps hue 0. */
export function hexToHsv(hex: string): Hsv | null {
  const c = parseHexColor(hex)
  if (!c) return null
  const r = c.r / 255
  const g = c.g / 255
  const b = c.b / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s: max === 0 ? 0 : d / max, v: max }
}

/** `#rrggbb` for a hue in degrees (any number, wrapped) and saturation and value from 0 to 1 (clamped). */
export function hsvToHex({ h, s, v }: Hsv): string {
  const hue = ((h % 360) + 360) % 360
  const sat = Math.min(1, Math.max(0, s))
  const val = Math.min(1, Math.max(0, v))
  const c = val * sat
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = val - c
  let rgb: [number, number, number]
  if (hue < 60) rgb = [c, x, 0]
  else if (hue < 120) rgb = [x, c, 0]
  else if (hue < 180) rgb = [0, c, x]
  else if (hue < 240) rgb = [0, x, c]
  else if (hue < 300) rgb = [x, 0, c]
  else rgb = [c, 0, x]
  return `#${rgb.map((n) => hex2((n + m) * 255)).join('')}`
}
