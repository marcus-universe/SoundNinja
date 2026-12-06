const APP_REPO = 'marcus-universe/SoundNinja'
const COMPANION_REPO = 'marcus-universe/companion-module-soundninja'

const RELEASES_API = `https://api.github.com/repos/${APP_REPO}/releases?per_page=30`
const COMPANION_API = `https://api.github.com/repos/${COMPANION_REPO}/releases/latest`
const FALLBACK_URL = `https://github.com/${APP_REPO}/releases/latest`
const RELEASES_PAGE_URL = `https://github.com/${APP_REPO}/releases`
// Stable asset aliases: every release re-uploads these names, so the links
// work before (and without) the GitHub API answering.
const LATEST_DOWNLOAD = `https://github.com/${APP_REPO}/releases/latest/download`
const COMPANION_REPO_URL = `https://github.com/${COMPANION_REPO}`
const COMPANION_FALLBACK_URL = `${COMPANION_REPO_URL}/releases/latest/download/SoundNinja-Companion.tgz`

const GITHUB_HEADERS = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
}

export interface ReleaseAsset {
  name: string
  browser_download_url: string
  size: number
}

export interface GithubRelease {
  tag_name: string
  name: string | null
  html_url: string
  published_at: string | null
  draft: boolean
  prerelease: boolean
  assets: ReleaseAsset[]
}

export type Platform = 'windows' | 'mac' | 'linux' | 'unknown'
export type OsKey = Exclude<Platform, 'unknown'>
export type Arch = 'x64' | 'arm64' | 'armhf'
export type AssetKind =
  | 'exe'
  | 'msi'
  | 'dmg'
  | 'appimage'
  | 'deb'
  | 'pacman'
  | 'aur'
  | 'companion'
  | 'other'

export interface ClassifiedAsset {
  name: string
  url: string
  kind: AssetKind
  platform: Platform
  arch: Arch | null
  size: number
}

export interface ReleaseView {
  tag: string
  name: string
  htmlUrl: string
  publishedAt: string | null
  prerelease: boolean
  assets: ClassifiedAsset[]
  byPlatform: Record<Platform, ClassifiedAsset[]>
}

/** One downloadable file as the page shows it. */
export interface DownloadLink {
  kind: AssetKind
  arch: Arch | null
  name: string
  url: string
  /** Bytes, or null until the GitHub API answered. */
  size: number | null
  /** False when `url` is the release page, not the file itself. */
  direct: boolean
}

export interface CompanionRelease {
  tag: string
  publishedAt: string | null
  htmlUrl: string
  url: string
  size: number | null
}

interface CatalogEntry {
  kind: AssetKind
  arch: Arch | null
  /** Stable alias name; null when the file name carries the version. */
  file: string | null
}

const CATALOG: Record<OsKey, CatalogEntry[]> = {
  windows: [
    { kind: 'exe', arch: 'x64', file: 'soundninja-windows-x64-setup.exe' },
  ],
  mac: [
    { kind: 'dmg', arch: 'arm64', file: 'soundninja-macos-arm64.dmg' },
    { kind: 'dmg', arch: 'x64', file: 'soundninja-macos-x64.dmg' },
  ],
  linux: [
    { kind: 'appimage', arch: 'x64', file: 'soundninja-linux-amd64.AppImage' },
    { kind: 'appimage', arch: 'arm64', file: 'soundninja-linux-arm64.AppImage' },
    { kind: 'deb', arch: 'x64', file: 'soundninja-linux-amd64.deb' },
    { kind: 'deb', arch: 'arm64', file: 'soundninja-linux-arm64.deb' },
    { kind: 'deb', arch: 'armhf', file: 'soundninja-linux-armhf.deb' },
    { kind: 'pacman', arch: 'x64', file: null },
    { kind: 'pacman', arch: 'arm64', file: null },
    { kind: 'aur', arch: null, file: null },
  ],
}

const PLATFORM_ORDER: Platform[] = ['windows', 'mac', 'linux', 'unknown']
const KIND_ORDER: AssetKind[] = [
  'exe',
  'msi',
  'dmg',
  'appimage',
  'deb',
  'pacman',
  'aur',
  'companion',
  'other',
]
const ARCH_ORDER: (Arch | null)[] = ['x64', 'arm64', 'armhf', null]

// Signatures, checksums and updater manifests are not downloads for people.
const IGNORED_ASSET = /\.(sig|asc|json|sha256|sha512|txt|yml|blockmap)$/
const STABLE_NAME = /^soundninja-(windows|macos|linux|bin|aur)-/

function archOf(lower: string): Arch | null {
  if (/(amd64|x86_64|x64)/.test(lower)) return 'x64'
  if (/(arm64|aarch64)/.test(lower)) return 'arm64'
  if (/(armhf|armv7)/.test(lower)) return 'armhf'
  return null
}

function classifyAsset(asset: ReleaseAsset): ClassifiedAsset | null {
  const lower = asset.name.toLowerCase()
  if (IGNORED_ASSET.test(lower)) return null

  let kind: AssetKind = 'other'
  let platform: Platform = 'unknown'

  if (lower.endsWith('.exe')) {
    kind = 'exe'
    platform = 'windows'
  } else if (lower.endsWith('.msi')) {
    kind = 'msi'
    platform = 'windows'
  } else if (lower.endsWith('.dmg')) {
    kind = 'dmg'
    platform = 'mac'
  } else if (lower.endsWith('.appimage')) {
    kind = 'appimage'
    platform = 'linux'
  } else if (lower.endsWith('.deb')) {
    kind = 'deb'
    platform = 'linux'
  } else if (/\.pkg\.tar\.(zst|xz)$/.test(lower)) {
    kind = 'pacman'
    platform = 'linux'
  } else if (/^soundninja-aur-.*\.tar\.gz$/.test(lower)) {
    kind = 'aur'
    platform = 'linux'
  } else if (lower.endsWith('.tgz') && lower.includes('companion')) {
    kind = 'companion'
  }

  return {
    name: asset.name,
    url: asset.browser_download_url,
    kind,
    platform,
    arch: kind === 'aur' || kind === 'companion' ? null : archOf(lower),
    size: asset.size,
  }
}

/**
 * Older releases carry the same build twice (versioned name + stable alias).
 * Keep one per kind and CPU, preferring the stable alias.
 */
function dedupe(assets: ClassifiedAsset[]): ClassifiedAsset[] {
  const picked = new Map<string, ClassifiedAsset>()
  for (const asset of assets) {
    const key =
      asset.kind === 'other' || asset.kind === 'companion'
        ? `name:${asset.name}`
        : `${asset.kind}:${asset.arch ?? ''}`
    const current = picked.get(key)
    if (
      !current ||
      (!STABLE_NAME.test(current.name.toLowerCase()) &&
        STABLE_NAME.test(asset.name.toLowerCase()))
    ) {
      picked.set(key, asset)
    }
  }
  return [...picked.values()].sort(
    (a, b) =>
      PLATFORM_ORDER.indexOf(a.platform) - PLATFORM_ORDER.indexOf(b.platform) ||
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
      ARCH_ORDER.indexOf(a.arch) - ARCH_ORDER.indexOf(b.arch),
  )
}

function toReleaseView(release: GithubRelease): ReleaseView {
  const assets = dedupe(
    (release.assets ?? [])
      .map(classifyAsset)
      .filter((a): a is ClassifiedAsset => a !== null),
  )
  const byPlatform: ReleaseView['byPlatform'] = {
    windows: assets.filter((a) => a.platform === 'windows'),
    mac: assets.filter((a) => a.platform === 'mac'),
    linux: assets.filter((a) => a.platform === 'linux'),
    unknown: assets.filter((a) => a.platform === 'unknown'),
  }
  return {
    tag: release.tag_name,
    name: release.name || release.tag_name,
    htmlUrl: release.html_url,
    publishedAt: release.published_at,
    prerelease: release.prerelease,
    assets,
    byPlatform,
  }
}

export function detectPlatform(): Platform {
  if (import.meta.server) return 'unknown'
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('win')) return 'windows'
  if (ua.includes('mac')) return 'mac'
  if (ua.includes('linux') || ua.includes('x11')) return 'linux'
  return 'unknown'
}

/**
 * CPU of this device, or null when the browser does not say. The user agent
 * string hides ARM on macOS, so ask User-Agent Client Hints where they exist.
 */
export async function detectArch(): Promise<Arch | null> {
  if (import.meta.server) return null
  const ua = navigator.userAgent.toLowerCase()
  if (/aarch64|arm64/.test(ua)) return 'arm64'
  if (/armv7/.test(ua)) return 'armhf'

  const uaData = (
    navigator as Navigator & {
      userAgentData?: {
        getHighEntropyValues?: (
          hints: string[],
        ) => Promise<{ architecture?: string; bitness?: string }>
      }
    }
  ).userAgentData
  try {
    const hints = await uaData?.getHighEntropyValues?.(['architecture', 'bitness'])
    if (hints?.architecture === 'arm') {
      return hints.bitness === '32' ? 'armhf' : 'arm64'
    }
    if (hints?.architecture === 'x86') return 'x64'
  } catch {
    // Hints are optional; fall through.
  }
  return /x86_64|x64|amd64|win64/.test(ua) ? 'x64' : null
}

function toLink(asset: ClassifiedAsset): DownloadLink {
  return {
    kind: asset.kind,
    arch: asset.arch,
    name: asset.name,
    url: asset.url,
    size: asset.size,
    direct: true,
  }
}

function preferredAssetUrl(release: ReleaseView, platform: Platform): string {
  const order: Record<OsKey, AssetKind[]> = {
    windows: ['exe', 'msi'],
    mac: ['dmg'],
    linux: ['appimage', 'deb'],
  }
  if (platform === 'unknown') return release.htmlUrl
  for (const kind of order[platform]) {
    const match = release.byPlatform[platform].find((a) => a.kind === kind)
    if (match) return match.url
  }
  return release.htmlUrl
}

export function useReleases() {
  const latest = useState<ReleaseView | null>('sn-release-latest', () => null)
  const older = useState<ReleaseView[]>('sn-release-older', () => [])
  const version = useState<string | null>('sn-release-version', () => null)
  const platformHref = useState('sn-release-href', () => FALLBACK_URL)
  const loading = useState('sn-release-loading', () => true)
  const error = useState('sn-release-error', () => false)
  const fetched = useState('sn-release-fetched', () => false)

  onMounted(async () => {
    if (fetched.value) return
    fetched.value = true
    loading.value = true
    error.value = false

    try {
      const res = await fetch(RELEASES_API, {
        headers: GITHUB_HEADERS,
        cache: 'no-store',
      })
      if (!res.ok) throw new Error(`GitHub API ${res.status}`)

      const data = (await res.json()) as GithubRelease[]
      const published = data.filter((r) => !r.draft)
      const stable = published.filter((r) => !r.prerelease)
      const pool = stable.length ? stable : published

      if (!pool.length) throw new Error('No releases')

      const [first, ...rest] = pool.map(toReleaseView)
      latest.value = first!
      older.value = rest
      version.value = first!.tag
      platformHref.value = preferredAssetUrl(first!, detectPlatform())
    } catch {
      error.value = true
      platformHref.value = FALLBACK_URL
    } finally {
      loading.value = false
    }
  })

  /**
   * Every download for one platform in the latest release. Until the API
   * answered (or when it failed) this is the static catalog behind the
   * stable alias links, so the page never waits on GitHub to be usable.
   */
  function downloadsFor(platform: OsKey): DownloadLink[] {
    const release = latest.value
    if (release) return release.byPlatform[platform].map(toLink)

    return CATALOG[platform].map((entry) => ({
      kind: entry.kind,
      arch: entry.arch,
      name: entry.file ?? '',
      url: entry.file ? `${LATEST_DOWNLOAD}/${entry.file}` : FALLBACK_URL,
      size: null,
      direct: entry.file !== null,
    }))
  }

  return {
    latest,
    older,
    version,
    platformHref,
    loading,
    error,
    downloadsFor,
    fallbackUrl: FALLBACK_URL,
    releasesPageUrl: RELEASES_PAGE_URL,
  }
}

/** Latest Bitfocus Companion module. Versioned apart from the app. */
export function useCompanionRelease() {
  const release = useState<CompanionRelease | null>('sn-companion', () => null)
  const fetched = useState('sn-companion-fetched', () => false)

  onMounted(async () => {
    if (fetched.value) return
    fetched.value = true

    try {
      const res = await fetch(COMPANION_API, {
        headers: GITHUB_HEADERS,
        cache: 'no-store',
      })
      if (!res.ok) throw new Error(`GitHub API ${res.status}`)

      const data = (await res.json()) as GithubRelease
      const packages = (data.assets ?? []).filter((a) =>
        a.name.toLowerCase().endsWith('.tgz'),
      )
      const asset =
        packages.find((a) => a.name === 'SoundNinja-Companion.tgz') ??
        packages[0]

      release.value = {
        tag: data.tag_name,
        publishedAt: data.published_at,
        htmlUrl: data.html_url,
        url: asset?.browser_download_url ?? COMPANION_FALLBACK_URL,
        size: asset?.size ?? null,
      }
    } catch {
      // Keep the stable alias link; the card just shows no version.
    }
  })

  return {
    release,
    downloadUrl: computed(() => release.value?.url ?? COMPANION_FALLBACK_URL),
    repoUrl: COMPANION_REPO_URL,
  }
}
