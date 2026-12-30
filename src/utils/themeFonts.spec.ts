import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { boldFamily, BUNDLED_FAMILIES, FONT_VARS, fontOfFamily, fontVars, THEME_FONTS, type ThemeFontId } from './themeFonts'
import { THEME_PRESETS } from './themePresets'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const styles = read('../assets/scss/base/_fonts.scss') + read('../assets/scss/base/_base.scss')
const ids = Object.keys(THEME_FONTS) as ThemeFontId[]

describe('the bundled fonts', () => {
  it('are all declared in the styles, and nothing else is', () => {
    const declared = [...styles.matchAll(/@font-face\s*\{\s*font-family: "([^"]+)"/g)].map((m) => m[1]!)
    expect([...new Set(declared)].sort()).toEqual([...BUNDLED_FAMILIES].sort())
  })

  it('are there as files', () => {
    const files = [...styles.matchAll(/url\('(@fontsource\/[^']+)'\)/g)].map((m) => m[1]!)
    // Three weights in two alphabets for each font but Nunito.
    expect(files).toHaveLength((ids.length - 1) * 6)
    for (const file of files) {
      expect(existsSync(new URL(`../../node_modules/${file}`, import.meta.url)), file).toBe(true)
    }
  })

  it('ship with their licenses', () => {
    const text = read('../../public/font-licenses.txt')
    for (const id of ids) expect(text, id).toContain(`\n${id}\n====`)
  })

  it('are each worn by a theme', () => {
    expect(new Set(THEME_PRESETS.map((theme) => theme.font))).toEqual(new Set(ids))
  })
})

describe('fontVars', () => {
  it('names one weight per variable and falls back to Nunito', () => {
    expect(fontVars('exo-2')).toEqual({
      '--font-regular': "'Exo2-Regular', 'Nunito-Regular', sans-serif",
      '--font-semibold': "'Exo2-SemiBold', 'Nunito-SemiBold', sans-serif",
      '--font-bold': "'Exo2-Bold', 'Nunito-Bold', sans-serif",
      '--font-black': "'Exo2-Bold', 'Nunito-Black', sans-serif",
    })
    expect(fontVars('nunito')['--font-black']).toBe("'Nunito-Black', sans-serif")
  })

  it('is found again from any of its values', () => {
    for (const id of ids) {
      for (const name of FONT_VARS) expect(fontOfFamily(fontVars(id)[name])).toBe(id)
      expect(fontOfFamily(boldFamily(id))).toBe(id)
    }
    expect(fontOfFamily('Arial')).toBeUndefined()
    expect(fontOfFamily('')).toBeUndefined()
  })
})
