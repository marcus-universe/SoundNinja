/**
 * Fetches ONNX Runtime, the library stem separation and Moonshine voice search
 * run on, into src-tauri/onnxruntime/. A build that has these features packs
 * the folder into the app:
 *
 *   node scripts/onnxruntime.mjs [rust target]
 *   npm run tauri -- build --config src-tauri/tauri.onnxruntime.json -- --features stems,speech
 *
 * With it comes the add-on that computes on the graphics card (WebGPU: Direct3D
 * 12 on Windows, Vulkan on Linux, Metal on macOS). There is none for Macs with
 * an Intel processor, and no newer runtime either, so they compute on the
 * processor with the last version made for them.
 *
 * The files are Microsoft's own (MIT), checked against the checksums below.
 * The runtime has to offer the API the `ort` crate asks for (feature `api-23`
 * in Cargo.toml), and the add-on asks for 1.24.4 or newer. Before moving to a
 * newer runtime, time a separation: 1.25 and 1.32 take twice as long on
 * processors with VNNI.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

const VERSION = '1.24.4'
/** The last one for Macs with an Intel processor. */
const INTEL_MAC_VERSION = '1.23.2'
const GPU_VERSION = '0.6.0'
const PYPI = 'https://files.pythonhosted.org/packages'

const BUILDS = {
  'x86_64-unknown-linux-gnu': {
    archive: `onnxruntime-linux-x64-${VERSION}.tgz`,
    sha256: '3a211fbea252c1e66290658f1b735b772056149f28321e71c308942cdb54b747',
    file: `libonnxruntime.so.${VERSION}`,
    as: 'libonnxruntime.so',
    gpu: {
      url: `${PYPI}/98/57/656e7b4071d754674fc9f749bcd9dc0229efc685b084ca71932a34d7cad4/onnxruntime_ep_webgpu-${GPU_VERSION}-py3-none-manylinux_2_28_x86_64.whl`,
      sha256: '791d991f2779ae23cdd273d4689413e798080cfa4b736012ec53da8cd14a7c79',
      files: ['libonnxruntime_providers_webgpu.so'],
    },
  },
  'aarch64-unknown-linux-gnu': {
    archive: `onnxruntime-linux-aarch64-${VERSION}.tgz`,
    sha256: '866109a9248d057671a039b9d725be4bd86888e3754140e6701ec621be9d4d7e',
    file: `libonnxruntime.so.${VERSION}`,
    as: 'libonnxruntime.so',
    gpu: {
      url: `${PYPI}/0b/03/9386f307447c5805774f8a870bd1eb0e853db0848a3213d419e17f6f113c/onnxruntime_ep_webgpu-${GPU_VERSION}-py3-none-manylinux_2_28_aarch64.whl`,
      sha256: '974d8d2cdc280bdb962ef19a306e5bd98ed17bfdfd40c8f540010fb48283740a',
      files: ['libonnxruntime_providers_webgpu.so'],
    },
  },
  'x86_64-pc-windows-msvc': {
    archive: `onnxruntime-win-x64-${VERSION}.zip`,
    sha256: 'd2319fddfb6ea4db99ccc4b60c85c517bcd855721f5daa6a06d40d7cb2ee2357',
    file: 'onnxruntime.dll',
    as: 'onnxruntime.dll',
    gpu: {
      url: `${PYPI}/0e/12/25312b2220bdf969a6cdc937e0faad9d6456cadbd602e88bced36f1011af/onnxruntime_ep_webgpu-${GPU_VERSION}-py3-none-win_amd64.whl`,
      sha256: '00853e242f74f4b9072e1620bce9222547c2f988265eb674b5749680c8d62fb9',
      files: ['onnxruntime_providers_webgpu.dll', 'dxcompiler.dll'],
    },
  },
  'aarch64-apple-darwin': {
    archive: `onnxruntime-osx-arm64-${VERSION}.tgz`,
    sha256: '93787795f47e1eee369182e43ed51b9e5da0878ab0346aecf4258979b8bba989',
    file: `libonnxruntime.${VERSION}.dylib`,
    as: 'libonnxruntime.dylib',
    gpu: {
      url: `${PYPI}/b7/36/87398c782af00f7f49efbff0b2e17f650b22788939e9b440a3e576ff73db/onnxruntime_ep_webgpu-${GPU_VERSION}-py3-none-macosx_14_0_universal2.whl`,
      sha256: 'a4cb7f57f74dcebf6b420413dbc6c7624fa8153ff546dbff2a21109935274cc5',
      files: ['libonnxruntime_providers_webgpu.dylib'],
    },
  },
  'x86_64-apple-darwin': {
    version: INTEL_MAC_VERSION,
    archive: `onnxruntime-osx-x86_64-${INTEL_MAC_VERSION}.tgz`,
    sha256: 'd10359e16347b57d9959f7e80a225a5b4a66ed7d7e007274a15cae86836485a6',
    file: `libonnxruntime.${INTEL_MAC_VERSION}.dylib`,
    as: 'libonnxruntime.dylib',
  },
}

/** The Rust target of the computer this runs on. */
function host() {
  const arch = { x64: 'x86_64', arm64: 'aarch64' }[process.arch] ?? process.arch
  const system = { linux: 'unknown-linux-gnu', win32: 'pc-windows-msvc', darwin: 'apple-darwin' }[process.platform]
  return `${arch}-${system}`
}

async function fetchChecked(url, sha256) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  const actual = createHash('sha256').update(bytes).digest('hex')
  if (actual !== sha256) throw new Error(`${url} is not the published file: ${actual}`)
  return bytes
}

/**
 * One file out of a zip archive, by the end of its path. GNU tar reads no zip
 * files, and not every system has another tool for them.
 */
function unzip(zip, name) {
  let at = zip.readUInt32LE(zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')) + 16)
  while (zip.readUInt32LE(at) === 0x02014b50) {
    const [nameLength, extraLength, commentLength] = [28, 30, 32].map((offset) => zip.readUInt16LE(at + offset))
    const path = zip.toString('utf8', at + 46, at + 46 + nameLength)
    if (path.endsWith(`/${name}`)) {
      const local = zip.readUInt32LE(at + 42)
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const content = zip.subarray(start, start + zip.readUInt32LE(at + 20))
      return zip.readUInt16LE(at + 10) === 0 ? content : inflateRawSync(content)
    }
    at += 46 + nameLength + extraLength + commentLength
  }
  throw new Error(`The archive has no ${name}`)
}

const target = process.argv[2] ?? host()
const build = BUILDS[target]
if (!build) {
  console.error(`No ONNX Runtime for ${target}. There is one for: ${Object.keys(BUILDS).join(', ')}`)
  process.exit(1)
}

const version = build.version ?? VERSION
const dest = fileURLToPath(new URL('../src-tauri/onnxruntime/', import.meta.url))
const stamp = join(dest, 'VERSION.txt')
const wanted = `ONNX Runtime ${version}${build.gpu ? ` with WebGPU ${GPU_VERSION}` : ''} ${target}\n`
const files = [build.as, ...(build.gpu?.files ?? [])]
if (files.every((file) => existsSync(join(dest, file))) && existsSync(stamp) && readFileSync(stamp, 'utf8') === wanted) {
  console.log(`${wanted.trim()} is there already`)
  process.exit(0)
}

const [runtime, gpu] = await Promise.all([
  fetchChecked(`https://github.com/microsoft/onnxruntime/releases/download/v${version}/${build.archive}`, build.sha256),
  build.gpu && fetchChecked(build.gpu.url, build.gpu.sha256),
])

/** Reads the files out of the runtime's archive. */
function unpacked(use) {
  if (build.archive.endsWith('.zip')) return use((file) => unzip(runtime, file.split('/').pop()))
  const work = mkdtempSync(join(tmpdir(), 'onnxruntime-'))
  try {
    writeFileSync(join(work, build.archive), runtime)
    execFileSync('tar', ['-xf', build.archive], { cwd: work, stdio: 'inherit' })
    return use((file) => readFileSync(join(work, build.archive.replace(/\.tgz$/, ''), file)))
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

const texts = ['LICENSE', 'ThirdPartyNotices.txt']
const contents = unpacked((read) => [[build.as, read(`lib/${build.file}`)], ...texts.map((text) => [text, read(text)])])
if (gpu) {
  for (const file of build.gpu.files) contents.push([file, unzip(gpu, file)])
  for (const text of texts) contents.push([`webgpu-${text}`, unzip(gpu, text)])
}
rmSync(dest, { recursive: true, force: true })
mkdirSync(dest, { recursive: true })
for (const [file, content] of contents) writeFileSync(join(dest, file), content)
writeFileSync(stamp, wanted)
console.log(`${wanted.trim()} → ${dest}`)
