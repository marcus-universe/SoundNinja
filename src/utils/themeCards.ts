/**
 * The themes as cards to pick from: what the settings draw for each built-in
 * theme and for each theme file of the user.
 */
import { boldFamily, fontVars } from '~/utils/themeFonts'
import { isLightTheme, THEME_FAMILIES, THEME_PRESETS, type ThemeFamily } from '~/utils/themePresets'
import { parseThemeCss, THEME_TOKEN_DEFAULTS, type ThemeTokens } from '~/utils/themeTokens'

/** One theme to pick. */
export interface ThemeCard {
  /** What the project setting `theme` takes. */
  id: string
  label: string
  tokens: ThemeTokens
  light: boolean
  /** Values for `font-family`: of the name and of the buttons in the picture. */
  font: string
  buttonFont: string
}

/** Cards under one heading. `own` are the user's theme files and custom CSS. */
export interface ThemeCardSection {
  id: ThemeFamily | 'own'
  cards: ThemeCard[]
}

/** Which themes to show. */
export type ThemeShade = 'all' | 'dark' | 'light'

/** The built-in themes, a section for each family. */
export const BUILT_IN_SECTIONS: ThemeCardSection[] = THEME_FAMILIES.map((family) => ({
  id: family,
  cards: THEME_PRESETS.filter((theme) => theme.family === family).map((theme) => ({
    id: theme.id,
    label: theme.label,
    tokens: theme.tokens,
    light: isLightTheme(theme.tokens),
    font: fontVars(theme.font)['--font-bold'],
    buttonFont: `'${boldFamily(theme.font)}', sans-serif`,
  })),
}))

/** The last value a stylesheet gives a variable. */
function lastValue(css: string, name: string): string | undefined {
  return [...css.matchAll(new RegExp(`(?<![\\w-])${name}\\s*:\\s*([^;}]+)`, 'g'))].at(-1)?.[1]?.trim()
}

/** The card of a theme that exists as CSS. What the CSS leaves open looks like the default theme, as it does on the board. */
export function cssCard(id: string, label: string, css: string): ThemeCard {
  const tokens = { ...THEME_TOKEN_DEFAULTS, ...parseThemeCss(css) }
  const font = lastValue(css, '--font-bold') ?? fontVars('nunito')['--font-bold']
  return {
    id,
    label,
    tokens,
    light: isLightTheme(tokens),
    font,
    buttonFont: lastValue(css, '--font-btn') ?? font,
  }
}

/** The sections with the cards of one shade. Sections that end up empty are left out. */
export function filterSections(sections: readonly ThemeCardSection[], shade: ThemeShade): ThemeCardSection[] {
  return sections
    .map(({ id, cards }) => ({
      id,
      cards: shade === 'all' ? cards : cards.filter((card) => card.light === (shade === 'light')),
    }))
    .filter((section) => section.cards.length > 0)
}
