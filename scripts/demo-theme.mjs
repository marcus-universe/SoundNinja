/**
 * Puts a demo project (see demo-project.mjs) into one of the built-in themes,
 * with tabs, groups and buttons in the colours that belong to it.
 *
 *   node scripts/demo-theme.mjs <project folder> <theme id>
 */
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createJiti } from 'jiti'

// red, orange, yellow, green, teal, cyan, blue, violet, pink: the order of `FROM`.
const PALETTES = {
  soundninja: ['#ff5d5d', '#ff922b', '#ffd43b', '#51cf66', '#20c997', '#22b8cf', '#4d8dff', '#9775fa', '#f06595'],
  'soundninja-light': ['#d64545', '#d9730d', '#c99a06', '#2f9e44', '#0c8f72', '#0c8599', '#2b6cd4', '#7048e8', '#d6336c'],
  'catppuccin-latte': ['#d20f39', '#fe640b', '#df8e1d', '#40a02b', '#179299', '#04a5e5', '#1e66f5', '#8839ef', '#ea76cb'],
  'catppuccin-frappe': ['#e78284', '#ef9f76', '#e5c890', '#a6d189', '#81c8be', '#99d1db', '#8caaee', '#ca9ee6', '#f4b8e4'],
  'catppuccin-macchiato': ['#ed8796', '#f5a97f', '#eed49f', '#a6da95', '#8bd5ca', '#91d7e3', '#8aadf4', '#c6a0f6', '#f5bde6'],
  'catppuccin-mocha': ['#f38ba8', '#fab387', '#f9e2af', '#a6e3a1', '#94e2d5', '#89dceb', '#89b4fa', '#cba6f7', '#f5c2e7'],
  'rose-pine': ['#eb6f92', '#f6c177', '#f6c177', '#9ccfd8', '#9ccfd8', '#9ccfd8', '#31748f', '#c4a7e7', '#ebbcba'],
  'rose-pine-moon': ['#eb6f92', '#f6c177', '#f6c177', '#9ccfd8', '#9ccfd8', '#9ccfd8', '#3e8fb0', '#c4a7e7', '#ea9a97'],
  'rose-pine-dawn': ['#b4637a', '#ea9d34', '#ea9d34', '#56949f', '#56949f', '#56949f', '#286983', '#907aa9', '#d7827e'],
  'tokyo-night': ['#f7768e', '#ff9e64', '#e0af68', '#9ece6a', '#73daca', '#7dcfff', '#7aa2f7', '#bb9af7', '#f7768e'],
  'tokyo-night-storm': ['#f7768e', '#ff9e64', '#e0af68', '#9ece6a', '#73daca', '#7dcfff', '#7aa2f7', '#bb9af7', '#f7768e'],
  'tokyo-night-light': ['#8c4351', '#965027', '#8f5e15', '#385f0d', '#33635c', '#006c86', '#2959aa', '#5a3e8e', '#8c4351'],
  nightcall: ['#f78fb3', '#f5b38a', '#f5d58a', '#9fd8a8', '#8ad4cf', '#8fc7f0', '#8a9bf0', '#c4a7f8', '#e6a0e0'],
  synthwave: ['#fe4450', '#f97e72', '#fede5d', '#72f1b8', '#36f9f6', '#36f9f6', '#6d77b3', '#b893ce', '#ff7edb'],
  redline: ['#ff3b30', '#ff8a1f', '#ffb020', '#d8d8dc', '#a0a0a8', '#d8d8dc', '#a0a0a8', '#ff5a4f', '#ff3b30'],
  matrix: ['#00e03c', '#7df07d', '#b4f5b4', '#00e03c', '#00b050', '#7df07d', '#00b050', '#00e03c', '#b4f5b4'],
  solarized: ['#dc322f', '#cb4b16', '#b58900', '#859900', '#2aa198', '#2aa198', '#268bd2', '#6c71c4', '#d33682'],
  monokai: ['#f92672', '#fd971f', '#e6db74', '#a6e22e', '#66d9ef', '#66d9ef', '#66d9ef', '#ae81ff', '#f92672'],
  dracula: ['#ff5555', '#ffb86c', '#f1fa8c', '#50fa7b', '#8be9fd', '#8be9fd', '#6272a4', '#bd93f9', '#ff79c6'],
  nord: ['#bf616a', '#d08770', '#ebcb8b', '#a3be8c', '#8fbcbb', '#88c0d0', '#5e81ac', '#b48ead', '#b48ead'],
  gruvbox: ['#fb4934', '#fe8019', '#fabd2f', '#b8bb26', '#8ec07c', '#8ec07c', '#83a598', '#d3869b', '#d3869b'],
  cobalt: ['#ff628c', '#ff9d00', '#ffc600', '#3ad900', '#2affdf', '#80fcff', '#0088ff', '#fb94ff', '#ff628c'],
}
const FROM = PALETTES.soundninja
/** The demo's tabs have colours of their own; these stand for them in a palette. */
const TABS = { Memes: 1, Stream: 7, Music: 5, Ambience: 3 }

const [folder, theme] = process.argv.slice(2)
const jiti = createJiti(import.meta.url, { alias: { '~': resolve(import.meta.dirname, '../src') } })
const { getPreset } = await jiti.import('../src/utils/themePresets.ts')
const palette = PALETTES[theme]
if (!folder || !palette || !getPreset(theme)) {
  console.error(`Usage: node scripts/demo-theme.mjs <project folder> <${Object.keys(PALETTES).join('|')}>`)
  process.exit(1)
}
const { tokens } = getPreset(theme)

const parts = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
/** `share` of `a`, the rest `b`. */
const mix = (a, b, share) => '#' + parts(a)
  .map((v, i) => Math.round(v * share + parts(b)[i] * (1 - share)).toString(16).padStart(2, '0')).join('')
const swap = (hex) => palette[FROM.indexOf(hex)] ?? hex

const db = new DatabaseSync(join(folder, 'project.sninja'))
db.exec('BEGIN')
for (const [key, value] of Object.entries({ ...tokens, theme })) {
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, String(value))
}
for (const { path, color } of db.prepare("SELECT path, color FROM sounds WHERE color LIKE '{%'").all()) {
  const own = swap(JSON.parse(color).border)
  const paint = { bg: mix(own, tokens.btnBg, 0.3), bgHover: mix(own, tokens.btnBg, 0.45), border: own, borderHover: own }
  db.prepare('UPDATE sounds SET color = ? WHERE path = ?').run(JSON.stringify(paint), path)
}
for (const { id, border_color } of db.prepare('SELECT id, border_color FROM separators').all()) {
  db.prepare('UPDATE separators SET border_color = ? WHERE id = ?').run(swap(border_color), id)
}
for (const [name, at] of Object.entries(TABS)) db.prepare('UPDATE tabs SET color = ? WHERE name = ?').run(palette[at], name)
db.exec('COMMIT')
db.close()
