import { describe, expect, it } from 'vitest'
import { themeFileName } from './themeFileName'

describe('themeFileName', () => {
  it('keeps plain names', () => {
    expect(themeFileName('Neon_Night-2')).toBe('Neon_Night-2')
  })

  it('keeps letters of every script', () => {
    expect(themeFileName('Mein Thema')).toBe('Mein_Thema')
    expect(themeFileName('Thème été')).toBe('Thème_été')
    expect(themeFileName('マイテーマ')).toBe('マイテーマ')
    expect(themeFileName('我的主题')).toBe('我的主题')
  })

  it('treats a letter with its accent the same however it was typed', () => {
    expect(themeFileName('The\u0300me')).toBe('Thème')
    // A script that writes its vowels as marks keeps them.
    expect(themeFileName('थीम')).toBe('थीम')
  })

  it('gives two names in another script two files', () => {
    expect(themeFileName('マイテーマ')).not.toBe(themeFileName('我的主题'))
  })

  it('lets nothing through that could leave the themes folder', () => {
    expect(themeFileName('../../evil')).toBe('______evil')
    expect(themeFileName('a\\b/c:d*e?f"g<h>i|j.css')).toBe('a_b_c_d_e_f_g_h_i_j_css')
  })

  it('falls back when no letter or digit is left', () => {
    expect(themeFileName('')).toBe('theme')
    expect(themeFileName('   ')).toBe('theme')
    expect(themeFileName('...')).toBe('theme')
    expect(themeFileName(null)).toBe('theme')
  })
})
