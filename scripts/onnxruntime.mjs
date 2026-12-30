/**
 * Fetches ONNX Runtime, the library stem separation and Moonshine voice search
 * run on, into src-tauri/onnxruntime/. A build that has these features packs
 * the folder into the app:
 *
 *   node scripts/onnxruntime.mjs [rust target]
 *   npm run tauri -- build --config src-tauri/tauri.onnxruntime.json -- --features stems,speech
 *
 * The files are Microsoft's own (MIT), one version, checked against the
 * checksums below. The version has to offer the API the `ort` crate asks for
 * (1.23 for the one in Cargo.toml).
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const VERSION = '1.23.2'
const BUILDS = {
  'x86_64-unknown-linux-gnu': {
    archive: `onnxruntime-linux-x64-${VERSION}.tgz`,
    sha256: '1fa4dcaef22f6f7d5cd81b28c2800414350c10116f5fdd46a2160082551c5f9b',
    file: `libonnxruntime.so.${VERSION}`,
    as: 'libonnxruntime.so',
  },
  'aarch64-unknown-linux-gnu': {
    archive: `onnxruntime-linux-aarch64-${VERSION}.tgz`,
    sha256: '7c63c73560ed76b1fac6cff8204ffe34fe180e70d6582b5332ec094810241e5c',
    file: `libonnxruntime.so.${VERSION}`,
    as: 'libonnxruntime.so',
  },
  'x86_64-pc-windows-msvc': {
    archive: `onnxruntime-win-x64-${VERSION}.zip`,
    sha256: '0b38df9af21834e41e73d602d90db5cb06dbd1ca618948b8f1d66d607ac9f3cd',
    file: 'onnxruntime.dll',
    as: 'onnxruntime.dll',
  },
  'aarch64-apple-darwin': {
    archive: `onnxruntime-osx-arm64-${VERSION}.tgz`,
    sha256: 'b4d513ab2b26f088c66891dbbc1408166708773d7cc4163de7bdca0e9bbb7856',
    file: `libonnxruntime.${VERSION}.dylib`,
    as: 'libonnxruntime.dylib',
  },
  'x86_64-apple-darwin': {
    archive: `onnxruntime-osx-x86_64-${VERSION}.tgz`,
    sha256: 'd10359e16347b57d9959f7e80a225a5b4a66ed7d7e007274a15cae86836485a6',
    file: `libonnxruntime.${VERSION}.dylib`,
    as: 'libonnxruntime.dylib',
  },
}

/** The Rust target of the computer this runs on. */
function host() {
  const arch = { x64: 'x86_64', arm64: 'aarch64' }[process.arch] ?? process.arch
  const system = { linux: 'unknown-linux-gnu', win32: 'pc-windows-msvc', darwin: 'apple-darwin' }[process.platform]
  return `${arch}-${system}`
}

const target = process.argv[2] ?? host()
const build = BUILDS[target]
if (!build) {
  console.error(`No ONNX Runtime for ${target}. There is one for: ${Object.keys(BUILDS).join(', ')}`)
  process.exit(1)
}

const dest = fileURLToPath(new URL('../src-tauri/onnxruntime/', import.meta.url))
const stamp = join(dest, 'VERSION.txt')
const wanted = `ONNX Runtime ${VERSION} ${target}\n`
if (existsSync(join(dest, build.as)) && existsSync(stamp) && readFileSync(stamp, 'utf8') === wanted) {
  console.log(`${wanted.trim()} is there already`)
  process.exit(0)
}

const url = `https://github.com/microsoft/onnxruntime/releases/download/v${VERSION}/${build.archive}`
const response = await fetch(url)
if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
const bytes = Buffer.from(await response.arrayBuffer())
const sha256 = createHash('sha256').update(bytes).digest('hex')
if (sha256 !== build.sha256) throw new Error(`${build.archive} is not the published file: ${sha256}`)

const work = mkdtempSync(join(tmpdir(), 'onnxruntime-'))
try {
  writeFileSync(join(work, build.archive), bytes)
  // Windows has a tar of its own that reads zip files; the one that Git
  // brings along does not.
  const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
  execFileSync(tar, ['-xf', build.archive], { cwd: work, stdio: 'inherit' })
  const from = join(work, build.archive.replace(/\.(tgz|zip)$/, ''))
  rmSync(dest, { recursive: true, force: true })
  mkdirSync(dest, { recursive: true })
  copyFileSync(join(from, 'lib', build.file), join(dest, build.as))
  for (const text of ['LICENSE', 'ThirdPartyNotices.txt']) copyFileSync(join(from, text), join(dest, text))
  writeFileSync(stamp, wanted)
} finally {
  rmSync(work, { recursive: true, force: true })
}
console.log(`${wanted.trim()} → ${dest}`)
