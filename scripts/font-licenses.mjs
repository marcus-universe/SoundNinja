/**
 * Writes public/font-licenses.txt: the license of every font the app ships.
 * The SIL Open Font License asks for its text to travel with the fonts.
 *
 *   node scripts/font-licenses.mjs
 *
 * Run it after adding a font or updating the @fontsource packages.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const { dependencies } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'))
const fonts = Object.keys(dependencies).filter((name) => name.startsWith('@fontsource/')).sort()

const sources = [
  ['nunito', 'src/assets/FONTS/Nunito-OFL.txt'],
  ...fonts.map((name) => [name.replace('@fontsource/', ''), `node_modules/${name}/LICENSE`]),
]
const line = '='.repeat(78)
const parts = sources.map(([name, file]) => {
  const text = readFileSync(root + file, 'utf8').replaceAll('\r\n', '\n').trim()
  return `${line}\n${name}\n${line}\n\n${text}\n`
})
writeFileSync(`${root}public/font-licenses.txt`, `Fonts in Sound Ninja\n\n${parts.join('\n')}`)
console.log(`${sources.length} fonts`)
