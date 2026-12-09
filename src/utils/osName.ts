import { ref } from 'vue'
import { arch, platform } from '@tauri-apps/plugin-os'
import { isRemote } from '~/utils/runtime'

/**
 * OS name. Seeded from the user agent so the first paint already knows Linux.
 * WebKitGTK draws a native `<select>` popup that ignores the theme, so the
 * first paint must already know Linux. plugin-os `platform()` is synchronous.
 */
function detectOsSync(): string {
  if (typeof navigator === 'undefined') return ''
  const blob = `${navigator.userAgent || ''} ${navigator.platform || ''}`
  if (/android/i.test(blob)) return 'android'
  if (/linux/i.test(blob)) return 'linux'
  if (/windows|win32|win64/i.test(blob)) return 'windows'
  if (/mac os|macintosh/i.test(blob)) return 'macos'
  return ''
}

/**
 * Name of the OS the page runs on, such as `windows`, `linux` or `macos`;
 * empty when unknown. Starts as a guess from the user agent, so it is set
 * before the first paint. `ensureOs` replaces the guess with what the OS
 * plugin reports.
 */
export const osName = ref(detectOsSync())

/**
 * Whether two paths name the same file. Upper and lower case only differ
 * where the file system tells them apart: on Linux, but not on Windows and
 * not on a Mac as it comes.
 */
export function sameFilePath(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/\\/g, '/')
  const caseMatters = osName.value === 'linux' && !/^[a-z]:\//i.test(norm(a))
  return caseMatters ? norm(a) === norm(b) : norm(a).toLowerCase() === norm(b).toLowerCase()
}

let started = false

/**
 * Puts the OS plugin's answer into `osName`. Runs once per page; further
 * calls do nothing. When the plugin fails, the user-agent guess stays.
 */
export function ensureOs() {
  if (started || !import.meta.client) return
  started = true
  if (!osName.value) osName.value = detectOsSync()
  // plugin-os `platform()` is synchronous (a string). Calling `.then` on it
  // throws in WebKit and the Theme Creator page dies with a 500.
  try {
    const name = platform() as string | Promise<string> | undefined
    if (typeof name === 'string' && name) osName.value = name
    else if (name && typeof (name as Promise<string>).then === 'function') {
      ;(name as Promise<string>).then((next) => { osName.value = next }).catch(() => {})
    }
  } catch { /* keep the sync guess */ }
}

/** Linux on an ARM CPU, judged from the user agent (`X11; Linux aarch64`). */
function looksLikeLinuxArm(): boolean {
  if (typeof navigator === 'undefined') return false
  const blob = `${navigator.userAgent || ''} ${navigator.platform || ''}`
  return /linux/i.test(blob) && !/android/i.test(blob) && /aarch64|arm64|armv\d/i.test(blob)
}

/**
 * Switch on reduced effects (`html.sn-lowfx`, see `base/_lowfx.scss`) for the
 * desktop app on Linux ARM. Decided from the user agent first so the first
 * paint is already right, then confirmed with what the OS plugin reports.
 * The browser mirror never gets it: there the page runs on someone's phone.
 */
export function applyPlatformEffects() {
  if (!import.meta.client || isRemote) return
  let lowFx = looksLikeLinuxArm()
  try {
    const os = platform() as unknown
    const cpu = arch() as unknown
    if (typeof os === 'string' && typeof cpu === 'string' && os && cpu) {
      lowFx = os === 'linux' && (cpu === 'aarch64' || cpu === 'arm')
    }
  } catch { /* keep the user-agent guess */ }
  document.documentElement.classList.toggle('sn-lowfx', lowFx)
}
