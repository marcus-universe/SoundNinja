/**
 * The fonts that come with the app. Each theme has one of them.
 *
 * Every weight is a font family of its own (`Quicksand-Bold`), declared in
 * `src/assets/scss/base/_fonts.scss`; Nunito, the font of the app itself, in
 * `_base.scss`. The styles name a weight through the variables in
 * {@link FONT_VARS}, so changing those changes the font everywhere.
 */

/** The bundled fonts by id, with the name to show. */
export const THEME_FONTS = {
  'nunito': 'Nunito',
  'quicksand': 'Quicksand',
  'dm-sans': 'DM Sans',
  'space-grotesk': 'Space Grotesk',
  'exo-2': 'Exo 2',
  'oxanium': 'Oxanium',
  'saira-semi-condensed': 'Saira Semi Condensed',
  'ibm-plex-mono': 'IBM Plex Mono',
  'source-sans-3': 'Source Sans 3',
  'fira-sans': 'Fira Sans',
  'outfit': 'Outfit',
  'inter': 'Inter',
  'ibm-plex-sans': 'IBM Plex Sans',
  'titillium-web': 'Titillium Web',
} as const

/** Id of a bundled font. */
export type ThemeFontId = keyof typeof THEME_FONTS

/** What every font falls back to, and what the app wore before themes had fonts. */
export const DEFAULT_FONT: ThemeFontId = 'nunito'

const WEIGHTS = {
  '--font-regular': 'Regular',
  '--font-semibold': 'SemiBold',
  '--font-bold': 'Bold',
  '--font-black': 'Black',
} as const

/** The CSS variables that carry the font of the interface, one per weight. */
export const FONT_VARS = Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]

/** The family of one weight. Only Nunito comes in black; the others are bold there. */
function family(font: ThemeFontId, weight: string): string {
  const name = THEME_FONTS[font].replaceAll(' ', '')
  return `${name}-${weight === 'Black' && font !== DEFAULT_FONT ? 'Bold' : weight}`
}

/** The bold family of a font, which buttons and tabs are written in. */
export function boldFamily(font: ThemeFontId): string {
  return family(font, 'Bold')
}

/**
 * The value of each of the {@link FONT_VARS} for a font. Characters the font
 * lacks come from Nunito, and Japanese and Chinese ones from the system.
 */
export function fontVars(font: ThemeFontId): Record<(typeof FONT_VARS)[number], string> {
  const value = (weight: string) => [...new Set([family(font, weight), family(DEFAULT_FONT, weight)])]
    .map((name) => `'${name}'`)
    .concat('sans-serif')
    .join(', ')
  return Object.fromEntries(
    Object.entries(WEIGHTS).map(([name, weight]) => [name, value(weight)]),
  ) as Record<(typeof FONT_VARS)[number], string>
}

/** The bundled font a value of `--font-regular` or a family name stands for. */
export function fontOfFamily(value: string): ThemeFontId | undefined {
  const name = (value.split(',')[0] ?? '').replace(/['"]/g, '').trim()
  return (Object.keys(THEME_FONTS) as ThemeFontId[])
    .find((font) => Object.values(WEIGHTS).some((weight) => family(font, weight) === name))
}

/** Every family of the bundled fonts, for the lists of the Theme Creator. */
export const BUNDLED_FAMILIES: string[] = (Object.keys(THEME_FONTS) as ThemeFontId[])
  .flatMap((font) => [...new Set(Object.values(WEIGHTS).map((weight) => family(font, weight)))])
