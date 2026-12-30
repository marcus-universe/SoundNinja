/**
 * The theme as it sits in the page.
 *
 * A theme reaches the page in one of two ways. The built-in color model sets
 * CSS variables inline on `<html>` (`applyThemeTokens`). A CSS theme (custom
 * CSS or a theme file) goes into one `<style>` tag. Inline variables outrank
 * the tag's `:root` rule, so a CSS theme only shows once they are cleared,
 * and the color model only once the tag is gone.
 */
import { FONT_VARS } from '~/utils/themeFonts'
import {
  buildThemeCss,
  parseThemeCss,
  parseThemeName,
  THEME_INLINE_VARS,
  THEME_TOKEN_DEFAULTS,
} from '~/utils/themeTokens'

/** Id of the `<style>` tag a CSS theme lives in. The web UI mirrors its text. */
export const THEME_STYLE_ID = 'sn-custom-theme'

/**
 * What a theme may set besides its colors: fonts, sizes, borders, spacing.
 * These pass through {@link normalizeThemeCss} as written, and the Theme
 * Creator is handed their current values when it opens.
 */
export const THEME_LAYOUT_VARS = [
  ...FONT_VARS,
  '--font-btn',
  '--font-tab',
  '--font-size-btn',
  '--font-size-tab',
  '--font-size-md',
  '--btn_width',
  '--border-radius',
  '--btn-border-width',
  '--tab-border-width',
  '--button-gap',
  '--btn_padding',
  '--gif-overlay',
  '--gif-overlay-hover',
  '--title-chip-pad-x',
  '--title-chip-pad-y',
] as const

/** `--name: value;` for one of the layout variables. Longer names first, so none is cut short. */
const LAYOUT_DECLARATION = new RegExp(
  `(${[...THEME_LAYOUT_VARS].sort((a, b) => b.length - a.length).join('|')})\\s*:\\s*([^;]+);`,
  'g',
)

/**
 * The CSS that goes into the page for a theme's CSS.
 *
 * Themes written by older versions carry a light and a dark set of colors.
 * Those are rebuilt as one flat `:root` block in today's variables, keeping
 * the layout variables the file sets. CSS that names none of the theme's
 * colors is somebody's own stylesheet and is returned as it is.
 */
export function normalizeThemeCss(css: string): string {
  const parsed = parseThemeCss(css)
  if (!parsed.primaryColor && !parsed.bg && !parsed.btnBg) return css
  const tokens = { ...THEME_TOKEN_DEFAULTS, ...parsed }
  const layout: Record<string, string> = {}
  for (const match of css.matchAll(LAYOUT_DECLARATION)) {
    const [, name, value] = match
    // A file that sets one twice means the later one, as CSS does.
    if (name && value) layout[name] = value
  }
  return buildThemeCss(parseThemeName(css) || 'theme', tokens, layout)
}

/** Puts a CSS theme into the page, replacing the one that was there. */
export function injectThemeCss(css: string): void {
  let tag = document.getElementById(THEME_STYLE_ID)
  if (!tag) {
    tag = document.createElement('style')
    tag.id = THEME_STYLE_ID
    document.head.appendChild(tag)
  }
  tag.textContent = normalizeThemeCss(css)
}

/** Takes the CSS theme out of the page; the inline color model shows again. */
export function removeThemeCss(): void {
  document.getElementById(THEME_STYLE_ID)?.remove()
}

/** Clears the color model's inline variables, so a CSS theme can take effect. */
export function clearInlineThemeVars(): void {
  const root = document.documentElement
  for (const name of THEME_INLINE_VARS) root.style.removeProperty(name)
}

/**
 * The theme on screen right now, as CSS variable values, whichever way it got
 * there. What the Theme Creator starts from.
 */
export function readAppliedTheme(): Record<string, string> {
  const computed = getComputedStyle(document.documentElement)
  const values: Record<string, string> = {}
  for (const name of [...THEME_INLINE_VARS, ...THEME_LAYOUT_VARS]) {
    values[name] = computed.getPropertyValue(name).trim()
  }
  return values
}
