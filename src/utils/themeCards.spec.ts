import { describe, expect, it } from 'vitest'
import { BUILT_IN_SECTIONS, cssCard, filterSections } from './themeCards'
import { fontVars } from './themeFonts'
import { THEME_PRESETS } from './themePresets'
import { buildThemeCss, THEME_TOKEN_DEFAULTS } from './themeTokens'

describe('the cards of the built-in themes', () => {
  it('show every theme once, in the font it brings', () => {
    const cards = BUILT_IN_SECTIONS.flatMap((section) => section.cards)
    expect(cards.map((card) => card.id).sort()).toEqual(THEME_PRESETS.map((theme) => theme.id).sort())
    expect(cards.find((card) => card.id === 'matrix')?.font).toContain('IBMPlexMono-Bold')
  })

  it('have no family without themes', () => {
    for (const section of BUILT_IN_SECTIONS) expect(section.cards.length, section.id).toBeGreaterThan(0)
  })
})

describe('cssCard', () => {
  it('takes colours and fonts from the file', () => {
    const css = buildThemeCss('Dusk', { ...THEME_TOKEN_DEFAULTS, bg: '#fafafa' }, {
      ...fontVars('exo-2'),
      '--font-btn': "'Arial', sans-serif",
    })
    const card = cssCard('file:dusk.css', 'Dusk', css)
    expect(card).toMatchObject({ id: 'file:dusk.css', label: 'Dusk', light: true, buttonFont: "'Arial', sans-serif" })
    expect(card.tokens.bg).toBe('#fafafa')
    expect(card.font).toBe(fontVars('exo-2')['--font-bold'])
  })

  it('looks like the default theme where the file says nothing', () => {
    const card = cssCard('custom', 'Own CSS', '.soundBtn { color: red; }')
    const { bg, btnBg, primaryColor } = THEME_TOKEN_DEFAULTS
    expect(card.tokens).toMatchObject({ bg, btnBg, primaryColor })
    expect(card.font).toBe(fontVars('nunito')['--font-bold'])
    expect(card.buttonFont).toBe(card.font)
  })

  it('takes the later value of two, and no variable for a longer one', () => {
    const css = ":root { --font-btn: 'A'; --font-btn: 'B'; --my--font-btn: 'C' }"
    expect(cssCard('x', 'x', css).buttonFont).toBe("'B'")
  })
})

describe('filterSections', () => {
  const ids = (shade: 'all' | 'dark' | 'light') =>
    filterSections(BUILT_IN_SECTIONS, shade).flatMap((section) => section.cards.map((card) => card.id))

  it('splits the themes into dark and light ones', () => {
    expect(ids('light').sort()).toEqual(['catppuccin-latte', 'rose-pine-dawn', 'soundninja-light', 'tokyo-night-light'])
    expect(ids('dark')).toHaveLength(THEME_PRESETS.length - 4)
    expect(ids('all')).toHaveLength(THEME_PRESETS.length)
  })

  it('leaves out families that have none of the kind', () => {
    expect(filterSections(BUILT_IN_SECTIONS, 'light').map((section) => section.id)).not.toContain('neon')
    expect(filterSections([{ id: 'own', cards: [] }], 'all')).toEqual([])
  })
})
