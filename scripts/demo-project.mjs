/**
 * Builds a folder project to show Sound Ninja with: tabs, groups, tags,
 * colours, sounds of several file types and buttons with moving images.
 * The screenshots of the website and the docs are taken of it.
 *
 *   node scripts/demo-project.mjs <empty folder>
 *
 * Needs ffmpeg and a connection: the sounds are synthesised, the images come
 * from GifSnap, which the app itself searches. Neither belongs in the
 * repository.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'

const run = promisify(execFile)
const root = resolve(process.argv[2] ?? '')
if (!process.argv[2] || (existsSync(root) && readdirSync(root).length)) {
  console.error('Usage: node scripts/demo-project.mjs <empty folder>')
  process.exit(1)
}

// The images are what the pictures are about: less of the shade over them.
const THEME = ':root { --gif-overlay: 0.5; --gif-overlay-hover: 0.2; }'

const TAGS = {
  loud: ['Loud', '#f86d6d'],
  chill: ['Chill', '#06d6a0'],
  animals: ['Animals', '#ffa94d'],
  music: ['Music', '#c77dff'],
  alert: ['Alert', '#ffd166'],
}

// What ffmpeg makes the sounds of. `t` is the time in seconds.
const tone = (f, len) => [`aevalsrc='0.4*sin(2*PI*${f}*t)*exp(-2*t)':d=${len}`]
const chord = (a, b, c, len) => [`aevalsrc='0.2*(sin(2*PI*${a}*t)+sin(2*PI*${b}*t)+sin(2*PI*${c}*t))*(0.6+0.4*sin(2*PI*2*t))':d=${len}`]
const noise = (color, len) => [`anoisesrc=color=${color}:d=${len}:a=0.4`]
const beat = (bpm, len) => [`aevalsrc='0.7*sin(2*PI*55*t)*exp(-9*mod(t,${60 / bpm}))+0.15*sin(2*PI*220*t)*exp(-5*mod(t,${30 / bpm}))':d=${len}`]
const sweep = (from, to, len) => [`aevalsrc='0.4*sin(2*PI*(${from}*t+${(to - from) / (2 * len)}*t*t))':d=${len}`]

const RED = '#ff5d5d', ORANGE = '#ff922b', YELLOW = '#ffd43b', GREEN = '#51cf66', TEAL = '#20c997'
const CYAN = '#22b8cf', BLUE = '#4d8dff', VIOLET = '#9775fa', PINK = '#f06595'

/** Colour, width in twelfths where it is not the space left over, and whether the group is folded. */
const GROUPS = {
  Classics: { color: ORANGE, width: 8 },
  Animals: { color: GREEN },
  'Quick Hits': { color: PINK, width: 6 },
  Drums: { color: BLUE, collapsed: true },
  Alerts: { color: RED, width: 6 },
  Scenes: { color: VIOLET },
  Loops: { color: CYAN, width: 8 },
  Stingers: { color: YELLOW },
  Nature: { color: TEAL, width: 8 },
  City: { color: BLUE },
}

/** Tab → group → sounds: [name, file type, source, tags, image (as GifSnap's search names it), colour of the button]. */
const BOARD = {
  Memes: {
    color: '#f76707',
    groups: {
      Classics: [
        ['Air Horn', 'mp3', chord(466, 587, 698, 1.6), ['loud', 'alert'], 'flamingo-family-pew-pew-pew-airhorn-benny-shilling.webp', RED],
        ['Drum Roll', 'wav', noise('white', 2.5), ['loud', 'animals'], 'https://static.klipy.com/ii/4e7bea9f7a3371424e6c16ebc93252fe/5c/50/270RHAe5Pa0o9E6P85td.webp', YELLOW],
        ['Confetti Pop', 'mp3', tone(880, 0.9), ['loud'], 'congrats-congratulations-17.webp', PINK],
        ['Awkward Crickets', 'ogg', [`aevalsrc='0.3*sin(2*PI*4200*t)*gt(mod(t,0.6),0.4)':d=4`], ['chill'], null, GREEN],
        ['Sad Trombone', 'mp3', sweep(311, 180, 2.2), ['music'], null, BLUE],
      ],
      Animals: [
        ['Vibing Cat', 'mp3', beat(96, 14), ['animals', 'music'], 'giphy_WhZqUDn0Msy2oKcXu4.gif', ORANGE],
        ['Office Cat', 'wav', noise('pink', 1.4), ['animals'], 'cat-typing-28.webp', CYAN],
        ['Happy Dog', 'ogg', tone(520, 0.8), ['animals', 'loud'], 'dog-dance-brazil-dance.webp', YELLOW],
        ['Tiny Ghost', 'mp3', sweep(500, 900, 1.5), ['chill'], 'https://static.klipy.com/ii/4e7bea9f7a3371424e6c16ebc93252fe/0d/87/WQ8Q1uy5Cq04Exk.webp', VIOLET],
      ],
      'Quick Hits': [
        ['Boing', 'mp3', sweep(180, 620, 0.5), ['loud'], null, PINK],
        ['Ding', 'wav', tone(1320, 0.9), ['alert'], null, YELLOW],
        ['Zap', 'mp3', sweep(1800, 200, 0.4), ['loud'], null, CYAN],
        ['Buzzer', 'ogg', chord(110, 117, 123, 1.1), ['alert'], null, RED],
        ['Whoosh', 'wav', noise('pink', 0.9), ['chill'], null, VIOLET],
        ['Correct!', 'mp3', chord(659, 784, 988, 0.8), ['alert'], null, GREEN],
      ],
      Drums: [
        ['Kick', 'wav', tone(58, 0.5), ['music'], null, BLUE],
        ['Snare', 'wav', noise('white', 0.3), ['music'], null, ORANGE],
        ['Clap', 'wav', noise('pink', 0.25), ['music'], null, GREEN],
        ['Cowbell', 'mp3', tone(800, 0.5), ['music'], null, YELLOW],
      ],
    },
  },
  Stream: {
    color: '#c77dff',
    groups: {
      Alerts: [
        ['New Subscriber', 'mp3', chord(523, 659, 784, 1.8), ['alert'], 'subscribe-like-2.webp', RED],
        ['Raid Incoming', 'wav', sweep(200, 800, 2), ['alert', 'loud'], 'https://static.klipy.com/ii/2f34308bfc69e8c858753b83566e3ab4/50/de/CDCNwI8QzWsZ8.webp', ORANGE],
        ['Level Up', 'mp3', sweep(400, 1200, 1), ['alert'], 'level-up-3.webp', GREEN],
        ['Heart Beat', 'ogg', beat(72, 5), ['chill'], 'https://static.klipy.com/ii/c44064a00e4b7451969381d90dea1769/fc/74/rfo1gPII.webp', PINK],
      ],
      Scenes: [
        ['Starting Soon', 'mp3', chord(220, 277, 330, 12), ['music'], 'timer-1.webp', VIOLET],
        ['Coffee Break', 'ogg', chord(196, 247, 294, 9), ['chill', 'music'], 'https://static.klipy.com/ii/e293a233a303a98e471f78d04e13a1b0/5e/54/whORm0DL.webp', ORANGE],
        ['Lift Off', 'wav', noise('brown', 4), ['loud'], 'giphy_d83OE0uPWpH6M4sjtU.gif', BLUE],
      ],
    },
  },
  Music: {
    color: '#00d4ff',
    groups: {
      Loops: [
        ['Synthwave Drive', 'mp3', beat(110, 16), ['music'], 'https://static.klipy.com/ii/d7aec6f6f171607374b2065c836f92f4/b6/cb/P5gslXdE.webp', PINK],
        ['Vinyl Groove', 'ogg', beat(88, 14), ['music', 'chill'], 'vinyl-record-6.webp', ORANGE],
        ['Club Meter', 'wav', beat(128, 8), ['music', 'loud'], 'https://static.klipy.com/ii/4e7bea9f7a3371424e6c16ebc93252fe/a3/68/jgu5v8P7X1QkkkEuqbj6.webp', GREEN],
        ['Soft Piano', 'mp3', chord(262, 330, 392, 10), ['music', 'chill'], 'piano-keyboard-1.webp', BLUE],
      ],
      Stingers: [
        ['Intro Hit', 'mp3', chord(147, 220, 294, 1.8), ['music'], null, YELLOW],
        ['Outro Swell', 'ogg', sweep(110, 440, 2.6), ['music'], null, VIOLET],
        ['Tape Stop', 'wav', sweep(700, 60, 1.2), ['music'], null, RED],
        ['Riser', 'mp3', sweep(220, 1400, 2.4), ['music', 'loud'], null, TEAL],
      ],
    },
  },
  Ambience: {
    color: '#06d6a0',
    groups: {
      Nature: [
        ['Ocean Waves', 'ogg', noise('brown', 12), ['chill'], 'water-waves-12.webp', CYAN],
        ['Sunset Beach', 'mp3', noise('pink', 11), ['chill'], 'beach-waves-5.webp', ORANGE],
        ['Rainy Window', 'mp3', noise('white', 10), ['chill'], 'https://static.klipy.com/ii/e293a233a303a98e471f78d04e13a1b0/97/7d/x26EyXNV.webp', BLUE],
        ['Thunder Strike', 'wav', noise('brown', 3), ['loud'], 'sky-clouds-38.webp', VIOLET],
        ['Fireplace', 'ogg', noise('velvet', 10), ['chill'], 'klipy_2606449130375181.gif', RED],
      ],
      City: [
        ['Subway', 'mp3', noise('brown', 6), ['chill'], null, BLUE],
        ['Café Chatter', 'ogg', noise('pink', 7), ['chill'], null, ORANGE],
        ['Night Traffic', 'wav', noise('brown', 6), ['chill'], null, VIOLET],
      ],
    },
  },
}
/** The same file under another name, in another tab: for "Find duplicates". */
const COPIES = [['Air Horn', 'Horn Blast', 'Stream', 'Alerts'], ['Ocean Waves', 'Sea Sounds', 'Music', 'Loops']]

/** A colour of the button as the app stores it: the border in full, the button in a dark shade of it. */
function paint(hex) {
  const shade = (part) => '#' + [1, 3, 5].map((at) => Math.round(parseInt(hex.slice(at, at + 2), 16) * part).toString(16).padStart(2, '0')).join('')
  return JSON.stringify({ bg: shade(0.34), bgHover: shade(0.5), border: hex, borderHover: hex, textHover: '#ffffff' })
}

const id = (text) => createHash('sha256').update(text).digest('hex').slice(0, 8)

const sounds = []
const separators = []
let order = 0
for (const [tab, { groups }] of Object.entries(BOARD)) {
  for (const [group, rows] of Object.entries(groups)) {
    separators.push({ id: id(`${tab}/${group}`), tab, name: group, first: order })
    for (const [name, type, source, tags, image, color] of rows) {
      sounds.push({ name, type, source, tags, image, color, tab, group, index: order++ })
    }
    for (const [of, name, toTab, toGroup] of COPIES) {
      if (toTab !== tab || toGroup !== group) continue
      const original = sounds.find((s) => s.name === of) ?? { name: of }
      sounds.push({ name, copyOf: of, type: original.type, tags: original.tags ?? [], tab, group, index: order++ })
    }
  }
}
for (const s of sounds) {
  if (s.copyOf) {
    const original = sounds.find((o) => o.name === s.copyOf)
    Object.assign(s, { type: original.type, source: original.source, tags: original.tags, color: original.color })
  }
  s.dir = join(root, 'sounds', s.tab, s.group)
  s.path = join(s.dir, `${s.name}.${s.type}`)
}

mkdirSync(join(root, 'gifs'), { recursive: true })
for (const s of sounds) mkdirSync(s.dir, { recursive: true })

/** `work` for every item, a few at a time. */
async function each(items, atOnce, work) {
  const queue = [...items]
  await Promise.all(Array.from({ length: atOnce }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) await work(item)
  }))
}

const CODEC = { mp3: ['-c:a', 'libmp3lame'], ogg: ['-c:a', 'libvorbis'], wav: ['-c:a', 'pcm_s16le'] }
await each(sounds.filter((s) => !s.copyOf), 6, async (s) => {
  await run('ffmpeg', [
    '-v', 'error', '-f', 'lavfi', '-i', s.source[0],
    '-ac', '2', '-ar', '44100', '-fflags', '+bitexact', '-map_metadata', '-1', ...CODEC[s.type], s.path,
  ])
  s.size = statSync(s.path).size
})
// Copied, not made again: two OGG files of the same sound differ.
for (const s of sounds.filter((s) => s.copyOf)) {
  copyFileSync(sounds.find((o) => o.name === s.copyOf).path, s.path)
  s.size = statSync(s.path).size
}

await each(sounds.filter((s) => s.image), 4, async (s) => {
  const answer = await fetch(new URL(s.image, 'https://media.gifsnap.com/gifs/'), { signal: AbortSignal.timeout(20_000) })
  if (!answer.ok) throw new Error(`${s.image}: HTTP ${answer.status}`)
  const bytes = Buffer.from(await answer.arrayBuffer())
  // The layout of `gifcache.rs`: the image under its hash, and its type.
  const type = bytes.subarray(0, 3).toString() === 'GIF' ? 'gif' : 'webp'
  s.gifId = createHash('sha256').update(bytes).digest('hex')
  const at = join(root, 'gifs', s.gifId)
  writeFileSync(`${at}.${type}`, bytes)
  writeFileSync(`${at}.mime`, `image/${type}`)
})

const db = new DatabaseSync(join(root, 'project.sninja'))
db.exec(`
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE tabs (name TEXT PRIMARY KEY, color TEXT, position INTEGER, button_align TEXT);
  CREATE TABLE sounds (path TEXT PRIMARY KEY, name TEXT, volume REAL, color TEXT, global_index INTEGER,
    active INTEGER, sound_id TEXT, gif_id TEXT, gif_pos_x REAL, gif_pos_y REAL, added_at INTEGER,
    file_size INTEGER, duration_secs REAL, looping INTEGER, rel_path TEXT);
  CREATE TABLE sound_tabs (sound_path TEXT, tab TEXT, tab_index INTEGER, group_id TEXT);
  CREATE TABLE separators (id TEXT PRIMARY KEY, tab TEXT, position INTEGER, name TEXT, border_color TEXT,
    name_color TEXT, bg_color TEXT, button_align TEXT, width INTEGER, collapsed INTEGER);
  CREATE TABLE tags (id TEXT PRIMARY KEY, name TEXT, color TEXT);
  CREATE TABLE sound_tags (sound_path TEXT, tag_id TEXT);
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
  BEGIN;
`)
const insert = (table, row) => db
  .prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`)
  .run(...Object.values(row))

// Three sounds on the pads of a controller, as "Set MIDI…" would store them.
const soundMidi = ['Air Horn', 'New Subscriber', 'Raid Incoming'].map((name, i) => (
  { soundId: id(sounds.find((s) => s.name === name).path), kind: 'note', channel: 10, number: 36 + i }
))
for (const [key, value] of Object.entries({ soundMidi: JSON.stringify(soundMidi), formatVersion: 2, soundCount: sounds.length, perSoundVolumeV1: true, showPlayer: true, theme: 'custom', customCss: THEME })) {
  insert('settings', { key, value: String(value) })
}
for (const [key, value] of Object.entries({ projectId: id(root), embedAudio: 0, embedGifs: 0, saveOptionsSet: 1, folderSync: 1 })) {
  insert('meta', { key, value: String(value) })
}
Object.entries(BOARD).forEach(([name, { color }], position) => insert('tabs', { name, color, position }))
for (const [key, [name, color]] of Object.entries(TAGS)) insert('tags', { id: id(key), name, color })
for (const s of separators) {
  // A group stands before its first sound, counted along its tab.
  const before = sounds.filter((x) => x.tab === s.tab && x.index < s.first).length
  insert('separators', { id: s.id, tab: s.tab, position: before, name: s.name, border_color: GROUPS[s.name].color, width: GROUPS[s.name].width ?? null, collapsed: GROUPS[s.name].collapsed ? 1 : 0 })
}
for (const s of sounds) {
  const inTab = sounds.filter((x) => x.tab === s.tab)
  insert('sounds', {
    path: s.path, name: s.name, volume: 1, color: s.color ? paint(s.color) : null, global_index: s.index, active: 0, sound_id: id(s.path),
    gif_id: s.gifId ?? null, gif_pos_x: 50, gif_pos_y: 50, added_at: Date.now() - s.index * 60_000, file_size: s.size, looping: 0,
    rel_path: relative(root, s.path),
  })
  insert('sound_tabs', { sound_path: s.path, tab: 'All', tab_index: s.index, group_id: null })
  insert('sound_tabs', { sound_path: s.path, tab: s.tab, tab_index: inTab.indexOf(s), group_id: id(`${s.tab}/${s.group}`) })
  for (const tag of s.tags) insert('sound_tags', { sound_path: s.path, tag_id: id(tag) })
}
db.exec('COMMIT')
db.close()
console.log(`${sounds.length} sounds in ${root}`)
