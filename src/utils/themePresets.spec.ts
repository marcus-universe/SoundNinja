import { describe, expect, it } from 'vitest'
import { contrastRatioHex, hexToRgb, readableOr } from './contrast'
import { isLightTheme, THEME_FAMILIES, THEME_PRESETS } from './themePresets'

/** What a color with alpha looks like on a solid one. */
function over(color: string, ground: string): string {
  const alpha = color.length === 9 ? Number.parseInt(color.slice(7), 16) / 255 : 1
  const [top, below] = [hexToRgb(color), hexToRgb(ground)]
  return `#${top.map((c, i) => Math.round(c * alpha + below[i]! * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`
}

/**
 * Themes from before there was this test that miss a mark. Their colors stay
 * as people know them; what is listed here has to be true, so that a color
 * that gets better is taken off the list.
 */
const KNOWN: Record<string, readonly string[]> = {
  'soundninja-light': ['button', 'text of a button under the pointer', 'accent under the pointer', 'button border under the pointer', 'tab border under the pointer'],
  'solarized': ['text of a button under the pointer', 'tab', 'tab under the pointer'],
  'dracula': ['text of a button under the pointer'],
  'nord': ['text of a button under the pointer'],
  'gruvbox': ['tab under the pointer'],
  'cobalt': ['text of a button under the pointer'],
}

describe('the built-in themes', () => {
  it('have ids and names of their own', () => {
    expect(new Set(THEME_PRESETS.map((theme) => theme.id)).size).toBe(THEME_PRESETS.length)
    expect(new Set(THEME_PRESETS.map((theme) => theme.label)).size).toBe(THEME_PRESETS.length)
  })

  it('are listed family by family', () => {
    const order = THEME_PRESETS.map((theme) => THEME_FAMILIES.indexOf(theme.family))
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(new Set(order).size).toBe(THEME_FAMILIES.length)
  })

  it('know which of them are light', () => {
    expect(THEME_PRESETS.filter((theme) => isLightTheme(theme.tokens)).map((theme) => theme.id)).toEqual([
      'soundninja-light', 'catppuccin-latte', 'rose-pine-dawn', 'tokyo-night-light',
    ])
  })

  describe.each(THEME_PRESETS)('$label', ({ id, tokens }) => {
    const passes = (what: string) => !KNOWN[id]?.includes(what)

    it.each([
      ['button', tokens.btnText, tokens.btnBg],
      ['text of a button under the pointer', tokens.btnTextHover, tokens.btnBgHover],
      ['tab', tokens.tabText, over(tokens.tabBg, tokens.bg)],
      ['tab under the pointer', tokens.tabTextHover, over(tokens.tabBgHover, tokens.bg)],
    ])('is readable: %s', (what, text, ground) => {
      expect(contrastRatioHex(text, ground) >= 4.5).toBe(passes(what))
    })

    it('is readable: the open tab', () => {
      expect(contrastRatioHex(readableOr(tokens.tabText, tokens.tabBorder), tokens.tabBorder)).toBeGreaterThanOrEqual(3)
    })

    it.each([
      ['accent', tokens.primaryColor],
      ['accent under the pointer', tokens.primaryHover],
      ['button border', tokens.btnBorder],
      ['button border under the pointer', tokens.btnBorderHover],
      ['tab border', tokens.tabBorder],
      ['tab border under the pointer', tokens.tabBorderHover],
    ])('stands out: %s', (what, color) => {
      expect(contrastRatioHex(color, tokens.bg) >= 3).toBe(passes(what))
    })
  })
})
