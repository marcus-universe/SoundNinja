/**
 * The six locale files have to stay in step: the same keys everywhere, and
 * in every string the placeholders its English source has. A key missing in
 * one language shows its dotted name in the UI; a placeholder that is
 * missing or misspelt shows the braces, or drops the value.
 *
 * The second half holds the files against the code: no call may name a key
 * that is not there, and no key may stay that nothing names any more.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { APP_HOTKEY_ACTIONS } from './hotkeys'
import { MIDI_ACTIONS } from './midi'
import { OPEN_PHASES } from './projectStatus'
import { SAVE_PHASES } from './saveProgress'

const LOCALES = ['en', 'de', 'es', 'fr', 'ja', 'zh-Hans'] as const
const SOURCE = 'en'

type Tree = { [key: string]: string | Tree }

function read(locale: string): Tree {
  const file = fileURLToPath(new URL(`../../i18n/locales/${locale}.json`, import.meta.url))
  return JSON.parse(readFileSync(file, 'utf8')) as Tree
}

/** Every string of a locale by its dotted key. */
function flatten(tree: Tree, prefix = ''): Map<string, unknown> {
  const out = new Map<string, unknown>()
  for (const [key, value] of Object.entries(tree)) {
    if (value !== null && typeof value === 'object') {
      for (const [inner, text] of flatten(value, `${prefix}${key}.`)) out.set(inner, text)
    } else {
      out.set(`${prefix}${key}`, value)
    }
  }
  return out
}

/** The named placeholders of a string, sorted: `{count}`, `{name}`. */
function placeholders(text: unknown): string {
  return [...String(text).matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join(',')
}

const strings = new Map(LOCALES.map((locale) => [locale, flatten(read(locale))]))
const source = strings.get(SOURCE)!

describe('locale files', () => {
  it('are compared against a source that has strings', () => {
    expect(source.size).toBeGreaterThan(500)
  })

  for (const locale of LOCALES) {
    const own = strings.get(locale)!

    it(`${locale}: has every key of the source and no other`, () => {
      const missing = [...source.keys()].filter((key) => !own.has(key))
      const extra = [...own.keys()].filter((key) => !source.has(key))
      expect({ missing, extra }).toEqual({ missing: [], extra: [] })
    })

    it(`${locale}: has text for every key`, () => {
      const empty = [...own].filter(([, text]) => typeof text !== 'string' || !text.trim()).map(([key]) => key)
      expect(empty).toEqual([])
    })

    it(`${locale}: keeps the placeholders of the source`, () => {
      const off = [...own]
        .filter(([key, text]) => source.has(key) && placeholders(text) !== placeholders(source.get(key)))
        .map(([key]) => key)
      expect(off).toEqual([])
    })

    it(`${locale}: uses no plural or linked-message syntax by accident`, () => {
      // vue-i18n reads `|` as a plural separator and `@:` as a link to
      // another key. None of the strings is meant that way.
      const off = [...own].filter(([, text]) => /\||@[:.]/.test(String(text))).map(([key]) => key)
      expect(off).toEqual([])
    })
  }
})

/** Every source file of the UI, tests left out. */
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) sources(path, out)
    else if (/\.(vue|ts)$/.test(name) && !name.endsWith('.spec.ts')) out.push(readFileSync(path, 'utf8'))
  }
  return out
}

/**
 * How the code names its keys. Four ways are in use, and each is read here:
 *
 * - written out in a call: `t('rename.confirm')`. Whatever stands there has
 *   to be a key, so a misspelt first part is seen as well;
 * - written out in a table: `labelKey: 'menu.save'`. Found as any quoted
 *   text under one of the top-level names of the source;
 * - put together from a prefix in the call: `` t(`saveProgress.${phase}`) ``;
 * - a table row's hint, its label key + 'Hint'.
 */
function keysInCode(files: string[], namespaces: string[]) {
  const quoted = new RegExp(`(['"\`])((?:${namespaces.join('|')})(?:\\.[A-Za-z0-9_]+)+)\\1`, 'g')
  const called = new Set<string>()
  const literals = new Set<string>()
  const prefixes = new Set<string>()
  const hints = new Set<string>()
  for (const text of files) {
    for (const match of text.matchAll(/(?:\$t|\bt|\btt|\bte)\(\s*(['"])([^'"\n]+)\1/g)) called.add(match[2] ?? '')
    for (const match of text.matchAll(quoted)) literals.add(match[2] ?? '')
    for (const match of text.matchAll(/(?:\$t|\bt|\btt)\(\s*`([A-Za-z0-9_.]+\.)\$\{/g)) prefixes.add(match[1] ?? '')
    if (/labelKey \+ 'Hint'/.test(text)) {
      for (const match of text.matchAll(/labelKey:\s*'([A-Za-z0-9_.]+)'/g)) hints.add(`${match[1]}Hint`)
    }
  }
  return { called, literals, prefixes, hints }
}

describe('locale keys and the code', () => {
  const files = sources(fileURLToPath(new URL('..', import.meta.url)))
  const namespaces = Object.keys(read(SOURCE))
  const { called, literals, prefixes, hints } = keysInCode(files, namespaces)

  // Quoted texts that look like a key and are none: file names, a template
  // expression, and database columns named in comments. They neither have to
  // exist nor do they keep a key of that name alive.
  for (const text of ['project.sninja', 'project.db', 'menu.id', 'tabs.name', 'settings.soundCount']) literals.delete(text)

  // The keys put together while the app runs, each from the list it is built from.
  const families = new Set([
    ...APP_HOTKEY_ACTIONS.map((action) => `settings.hotkeys.action.${action}`),
    ...MIDI_ACTIONS.map((action) => `settings.midi.action.${action}`),
    ...SAVE_PHASES.map((phase) => `saveProgress.${phase}`),
    ...OPEN_PHASES.map((phase) => `openProgress.${phase}`),
  ])

  it('finds the ways the code names a key', () => {
    expect(called.size).toBeGreaterThan(300)
    expect(literals.size).toBeGreaterThan(400)
    expect(hints.size).toBeGreaterThan(10)
  })

  it('knows the list behind every key that is put together', () => {
    // A new `` t(`some.prefix.${x}`) `` needs its list added to `families`.
    expect([...prefixes].sort()).toEqual(['openProgress.', 'saveProgress.', 'settings.hotkeys.action.', 'settings.midi.action.'])
  })

  it('names no key the source lacks', () => {
    const missing = [...new Set([...called, ...literals, ...hints, ...families])]
      .filter((key) => typeof source.get(key) !== 'string')
    expect(missing).toEqual([])
  })

  it('holds no key that nothing names', () => {
    const named = (key: string) => called.has(key) || literals.has(key) || hints.has(key) || families.has(key)
    expect([...source.keys()].filter((key) => !named(key))).toEqual([])
  })
})
