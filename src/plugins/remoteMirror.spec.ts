/**
 * A browser running the web UI sends the store actions it runs to the
 * desktop, and the server passes on only those on its own list. The two lists
 * and the store ids live in different languages, so nothing but this test
 * notices when they drift apart: an action missing on the server's side
 * simply does nothing in the browser.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

function read(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')
}

const plugin = read('./remoteMirror.ts')
const server = read('../../src-tauri/src/webui/mod.rs')

function quoted(text: string, quote: string): string[] {
  return [...text.matchAll(new RegExp(`${quote}([A-Za-z]+)${quote}`, 'g'))].map((m) => m[1]!)
}

/** The names in `const <name> = new Set([...])` of the plugin. */
function pluginActions(name: string): string[] {
  const block = new RegExp(`const ${name} = new Set\\(\\[([^\\]]*)\\]\\)`).exec(plugin)
  if (!block) throw new Error(`${name} not found in remoteMirror.ts`)
  return quoted(block[1]!, "'").sort()
}

/** The names in the `"<store>" => matches!(name, ...)` arm of `action_allowed`. */
function serverActions(store: string): string[] {
  const from = server.indexOf('fn action_allowed(')
  const arm = new RegExp(`"${store}" => matches!\\(\\s*name,([^)]*)\\)`).exec(server.slice(from))
  if (!arm) throw new Error(`no arm for "${store}" in action_allowed`)
  return quoted(arm[1]!, '"').sort()
}

describe('actions a browser may run on the desktop', () => {
  it('names the project store by the id the store is defined with', () => {
    const id = /const PROJECT_STORE_ID = '([^']+)'/.exec(plugin)?.[1]
    expect(id).toBeTruthy()
    expect(read('../stores/project.ts')).toContain(`defineStore('${id}'`)
    expect(serverActions(id!).length).toBeGreaterThan(0)
  })

  it('lists the same project actions in the browser and on the server', () => {
    expect(pluginActions('PROJECT_ACTIONS')).toEqual(serverActions('project'))
  })

  it('lists the same settings actions in the browser and on the server', () => {
    expect(read('../stores/appSettings.ts')).toContain("defineStore('appSettings'")
    expect(pluginActions('SETTINGS_ACTIONS')).toEqual(serverActions('appSettings'))
  })
})
