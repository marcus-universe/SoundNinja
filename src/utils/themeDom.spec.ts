import { describe, expect, it } from 'vitest'
import { normalizeThemeCss, THEME_LAYOUT_VARS } from './themeDom'
import { boldFamily, FONT_VARS, fontOfFamily, fontVars } from './themeFonts'
import { buildThemeCss, THEME_INLINE_VARS, THEME_TOKEN_DEFAULTS } from './themeTokens'

/** The declarations of one variable in a stylesheet, in order. */
function declared(css: string, name: string): string[] {
  const escaped = name.replace(/[-_]/g, '\\$&')
  return [...css.matchAll(new RegExp(`(?<![\\w-])${escaped}\\s*:\\s*([^;]+);`, 'g'))].map((m) => m[1] ?? '')
}

describe('normalizeThemeCss', () => {
  it('leaves CSS alone that sets none of the theme colors', () => {
    const own = '.soundBtn { transform: rotate(2deg); }\n:root { --btn_width: 20rem; }'
    expect(normalizeThemeCss(own)).toBe(own)
  })

  it('rebuilds a theme as one flat block under its own name', () => {
    const css = '/* SoundNinja Theme: Dusk */\n:root { --primary_color: #ff8800; --color-bg: #101418; }'
    const flat = normalizeThemeCss(css)
    expect(flat).toContain('/* SoundNinja Theme: Dusk */')
    expect(flat.match(/:root\s*\{/g)).toHaveLength(1)
    expect(declared(flat, '--primary_color')).toEqual(['#ff8800'])
    expect(declared(flat, '--color-bg')).toEqual(['#101418'])
  })

  it('keeps the font of the interface a saved theme names', () => {
    const vars = fontVars('ibm-plex-mono')
    const flat = normalizeThemeCss(buildThemeCss('Mono', THEME_TOKEN_DEFAULTS, {
      ...vars,
      '--font-btn': `'${boldFamily('ibm-plex-mono')}', sans-serif`,
    }))
    for (const name of FONT_VARS) expect(declared(flat, name), name).toEqual([vars[name]])
    expect(fontOfFamily(declared(flat, '--font-regular')[0] ?? '')).toBe('ibm-plex-mono')
  })

  it('names a theme without a name comment "theme"', () => {
    expect(normalizeThemeCss(':root { --primary_color: #ff8800; }')).toContain('/* SoundNinja Theme: theme */')
  })

  it('keeps every layout variable the file sets', () => {
    const lines = THEME_LAYOUT_VARS.map((name, i) => `  ${name}: ${i + 1}px;`).join('\n')
    const flat = normalizeThemeCss(`:root {\n  --primary_color: #ff8800;\n${lines}\n}`)
    THEME_LAYOUT_VARS.forEach((name, i) => {
      expect(declared(flat, name), name).toEqual([`${i + 1}px`])
    })
  })

  it('tells a variable from a longer one that starts the same', () => {
    const flat = normalizeThemeCss(
      ':root { --primary_color: #ff8800; --gif-overlay-hover: 0.2; --gif-overlay: 0.6; }',
    )
    expect(declared(flat, '--gif-overlay-hover')).toEqual(['0.2'])
    expect(declared(flat, '--gif-overlay')).toEqual(['0.6'])
  })

  it('takes the later value when a file sets a layout variable twice', () => {
    const flat = normalizeThemeCss(
      ':root { --primary_color: #ff8800; --btn_width: 10rem; }\n.dark { --btn_width: 14rem; }',
    )
    expect(declared(flat, '--btn_width')).toEqual(['14rem'])
  })

  it('keeps a value as written, also one that looks like a replacement pattern', () => {
    const flat = normalizeThemeCss(":root { --primary_color: #ff8800; --font-btn: 'A$&B', $1; }")
    expect(declared(flat, '--font-btn')).toEqual(["'A$&B', $1"])
  })
})

describe('theme variable lists', () => {
  it('name each variable once', () => {
    expect(new Set(THEME_LAYOUT_VARS).size).toBe(THEME_LAYOUT_VARS.length)
    expect(new Set(THEME_INLINE_VARS).size).toBe(THEME_INLINE_VARS.length)
  })
})
