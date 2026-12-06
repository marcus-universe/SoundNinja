<script setup lang="ts">
import type {
  Arch,
  AssetKind,
  ClassifiedAsset,
  DownloadLink,
  OsKey,
  Platform,
} from '~/composables/useReleases'
import type { GuideStep } from '~/components/DownloadGuide.vue'

type DistroKey = 'ubuntu' | 'arch' | 'fedora' | 'nixos' | 'steamos' | 'all'
type GuideKey = 'windows' | 'mac' | Exclude<DistroKey, 'all'>

const { t, locale } = useI18n()
const localePath = useLocalePath()
const { latest, older, loading, error, downloadsFor, fallbackUrl, releasesPageUrl } =
  useReleases()
const companion = useCompanionRelease()

useHead(() => ({
  title: `${t('downloadPage.title')} — SoundNinja`,
  meta: [{ name: 'description', content: t('downloadPage.subtitle') }],
}))

const OS_KEYS: OsKey[] = ['windows', 'mac', 'linux']
const DISTRO_KEYS: DistroKey[] = [
  'ubuntu',
  'arch',
  'fedora',
  'nixos',
  'steamos',
  'all',
]
const GUIDE_DISTROS = DISTRO_KEYS.filter(
  (key): key is Exclude<DistroKey, 'all'> => key !== 'all',
)

const platformIcons: Record<Platform, string> = {
  windows: 'ri:windows-fill',
  mac: 'ic:baseline-apple',
  linux: 'fa7-brands:linux',
  unknown: 'ri:box-3-line',
}

const distroIcons: Record<DistroKey, string> = {
  ubuntu: 'fa7-brands:ubuntu',
  arch: 'fa7-brands:arch-linux',
  fedora: 'fa7-brands:fedora',
  nixos: 'simple-icons:nixos',
  steamos: 'fa7-brands:steam',
  all: 'ri:box-3-line',
}

/** Which package each distro guide installs. */
const distroKind: Record<Exclude<DistroKey, 'all'>, AssetKind> = {
  ubuntu: 'deb',
  arch: 'pacman',
  fedora: 'appimage',
  nixos: 'appimage',
  steamos: 'appimage',
}

/** Shell commands per guide step. Globs keep them CPU-independent. */
const guideCode: Record<GuideKey, (string | undefined)[]> = {
  windows: [],
  mac: [],
  ubuntu: [
    undefined,
    'cd ~/Downloads\nsudo apt install ./soundninja-linux-*.deb',
  ],
  arch: [
    undefined,
    'cd ~/Downloads\nsudo pacman -U ./soundninja-bin-*.pkg.tar.*',
  ],
  fedora: [
    undefined,
    'cd ~/Downloads\nchmod +x soundninja-linux-*.AppImage\n./soundninja-linux-*.AppImage',
  ],
  nixos: [
    undefined,
    'cd ~/Downloads\nnix-shell -p appimage-run --run "appimage-run ./soundninja-linux-*.AppImage"',
  ],
  steamos: [undefined, 'chmod +x ~/Downloads/soundninja-linux-*.AppImage'],
}

/** Installer scripts live in `public/install/`, one per distribution. */
const INSTALL_BASE = 'https://soundninja.marcus-universe.com/install'

function installScriptUrl(key: Exclude<DistroKey, 'all'>) {
  return `${INSTALL_BASE}/${key}.sh`
}

function installCommand(key: Exclude<DistroKey, 'all'>) {
  return `curl -fsSL ${installScriptUrl(key)} | sh`
}

const os = ref<OsKey>('windows')
const distro = ref<DistroKey>('ubuntu')
/** CPU of this device, and the platform it belongs to. */
const cpu = ref<Arch | null>(null)
const devicePlatform = ref<Platform>('unknown')
const root = ref<HTMLElement | null>(null)

const osOptions = computed(() =>
  OS_KEYS.map((key) => ({
    value: key,
    label: t(`downloadPage.platforms.${key}`),
    icon: platformIcons[key],
  })),
)

const distroOptions = computed(() =>
  DISTRO_KEYS.map((key) => ({
    value: key,
    label: t(`downloadPage.distros.${key}`),
    icon: distroIcons[key],
  })),
)

function isOs(value: string | null): value is OsKey {
  return OS_KEYS.includes(value as OsKey)
}

function isDistro(value: string | null): value is DistroKey {
  return DISTRO_KEYS.includes(value as DistroKey)
}

function detectDistro(): DistroKey {
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('fedora')) return 'fedora'
  if (ua.includes('steam')) return 'steamos'
  return 'ubuntu'
}

const route = useRoute()

function queryValue(key: 'os' | 'distro') {
  const value = route.query[key]
  return (Array.isArray(value) ? value[0] : value) ?? null
}

/** Docs deep-link here with ?os=linux&distro=arch. */
function applyQuery() {
  const queryOs = queryValue('os')
  const queryDistro = queryValue('distro')

  if (isOs(queryOs)) os.value = queryOs
  else if (isDistro(queryDistro)) os.value = 'linux'

  if (isDistro(queryDistro)) distro.value = queryDistro
}

// The router can settle the query after this page has hydrated, and links
// from the docs change it without a reload: follow it instead of reading once.
watch(() => [queryValue('os'), queryValue('distro')].join(), applyQuery)

onMounted(() => {
  // No choice in the URL: start on what this device runs.
  const detected = detectPlatform()
  devicePlatform.value = detected
  if (detected !== 'unknown') os.value = detected
  distro.value = detectDistro()
  applyQuery()

  detectArch().then((arch) => {
    cpu.value = arch
  })

  // The server can only render a plain `hidden`. Upgrade the panels so
  // find-in-page can reach the guides that are not selected.
  root.value
    ?.querySelectorAll<HTMLElement>('[data-panel][hidden]')
    .forEach((panel) => panel.setAttribute('hidden', 'until-found'))
})

/** Keep the choice in the URL so the page can be shared and reloaded. */
async function syncUrl() {
  await nextTick()
  const url = new URL(window.location.href)
  url.searchParams.set('os', os.value)
  if (os.value === 'linux') url.searchParams.set('distro', distro.value)
  else url.searchParams.delete('distro')
  window.history.replaceState(window.history.state, '', url)
}

/** Find-in-page revealed a hidden panel: make it the selected one. */
function reveal(nextOs: OsKey, nextDistro?: DistroKey) {
  os.value = nextOs
  if (nextDistro) distro.value = nextDistro
}

function hiddenUnless(selected: boolean) {
  return selected ? undefined : ('until-found' as const)
}

/** Downloads of one kind, the CPU of this device first. */
function linksFor(platform: OsKey, kind: AssetKind): DownloadLink[] {
  // The detected CPU only says something about this device's own platform.
  // Elsewhere lead with the common one: every Mac sold since 2020 is Apple Silicon.
  const fallback = platform === 'mac' ? 'arm64' : 'x64'
  const preferred =
    devicePlatform.value === platform ? (cpu.value ?? fallback) : fallback
  return downloadsFor(platform)
    .filter((link) => link.kind === kind)
    .sort(
      (a, b) =>
        Number(b.arch === preferred) - Number(a.arch === preferred),
    )
}

function stepsFor(key: GuideKey): GuideStep[] {
  return [1, 2, 3].map((n, index) => ({
    text: t(`downloadPage.guide.${key}.step${n}`),
    code: guideCode[key][index],
  }))
}

const releaseUrl = computed(() => latest.value?.htmlUrl ?? fallbackUrl)
const linuxDownloads = computed(() => downloadsFor('linux'))

function archLabel(arch: Arch | null, platform: Platform) {
  if (!arch) return null
  if (platform === 'mac') {
    return t(`downloadPage.arch.${arch === 'arm64' ? 'appleSilicon' : 'intel'}`)
  }
  return t(`downloadPage.arch.${arch}`)
}

function kindLabel(kind: AssetKind, name: string) {
  return kind === 'other' ? name : t(`downloadPage.assets.${kind}`)
}

function assetLabel(asset: ClassifiedAsset) {
  return [kindLabel(asset.kind, asset.name), archLabel(asset.arch, asset.platform)]
    .filter(Boolean)
    .join(' · ')
}

function formatSize(bytes: number | null) {
  if (!bytes) return null
  const mega = bytes >= 1024 * 1024
  return new Intl.NumberFormat(locale.value, {
    style: 'unit',
    unit: mega ? 'megabyte' : 'kilobyte',
    maximumFractionDigits: mega ? 1 : 0,
  }).format(bytes / (mega ? 1024 * 1024 : 1024))
}

function formatDate(iso: string | null) {
  if (!iso) return null
  try {
    return new Intl.DateTimeFormat(locale.value, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(iso))
  } catch {
    return iso.slice(0, 10)
  }
}

function platformGroups(release: { byPlatform: Record<Platform, ClassifiedAsset[]> }) {
  return (['windows', 'mac', 'linux', 'unknown'] as Platform[])
    .map((platform) => ({ platform, assets: release.byPlatform[platform] }))
    .filter((group) => group.assets.length)
}
</script>

<template>
  <div ref="root" class="mx-auto max-w-5xl px-4 pt-24 pb-16 sm:px-6 sm:pt-28">
    <header class="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
      <div>
        <h1 class="text-3xl font-extrabold sm:text-4xl">
          {{ t('downloadPage.title') }}
        </h1>
        <p class="mt-3 max-w-xl text-ink/75">
          {{ t('downloadPage.subtitle') }}
        </p>
      </div>

      <!-- Fixed height: the line fills in once GitHub answers, nothing shifts. -->
      <p class="min-h-6 text-sm font-semibold text-ink/60">
        <template v-if="latest">
          {{ t('downloadPage.version', { version: latest.tag }) }}
          <template v-if="formatDate(latest.publishedAt)">
            · {{ t('downloadPage.published', { date: formatDate(latest.publishedAt) }) }}
          </template>
          ·
          <a
            :href="latest.htmlUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="text-primary hover:underline"
          >
            {{ t('downloadPage.releaseNotes') }}
          </a>
        </template>
        <span v-else-if="loading" role="status">
          {{ t('downloadPage.loading') }}
        </span>
        <template v-else-if="error">
          {{ t('downloadPage.error') }}
          <a
            :href="releasesPageUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="text-primary hover:underline"
          >
            {{ t('downloadPage.viewOnGithub') }}
          </a>
        </template>
      </p>
    </header>

    <section class="mt-8" :aria-label="t('downloadPage.latest')">
      <ChoiceGroup
        v-model="os"
        :options="osOptions"
        :legend="t('downloadPage.choosePlatform')"
        size="lg"
        legend-hidden
        @update:model-value="syncUrl"
      />

      <!--
        Panels carry no padding or gap themselves: `hidden="until-found"`
        hides only their contents, so the box stays in the layout.
      -->
      <div class="mt-4 sm:mt-5">
        <div
          data-panel
          :hidden="hiddenUnless(os === 'windows')"
          @beforematch="reveal('windows')"
        >
          <div class="card p-5 sm:p-8">
            <DownloadGuide
              :title="t('downloadPage.panelTitle', { platform: t('downloadPage.platforms.windows') })"
              :requirement="t('downloadPage.requirements.windows')"
              platform="windows"
              :links="linksFor('windows', 'exe')"
              :steps="stepsFor('windows')"
              :guide-to="localePath('/docs/installation')"
              :release-url="releaseUrl"
            />
          </div>
        </div>

        <div
          data-panel
          :hidden="hiddenUnless(os === 'mac')"
          @beforematch="reveal('mac')"
        >
          <div class="card p-5 sm:p-8">
            <DownloadGuide
              :title="t('downloadPage.panelTitle', { platform: t('downloadPage.platforms.mac') })"
              :requirement="t('downloadPage.requirements.mac')"
              platform="mac"
              :links="linksFor('mac', 'dmg')"
              :steps="stepsFor('mac')"
              :guide-to="localePath('/docs/installation')"
              :release-url="releaseUrl"
            />
          </div>
        </div>

        <div
          data-panel
          :hidden="hiddenUnless(os === 'linux')"
          @beforematch="reveal('linux')"
        >
          <div class="card p-5 sm:p-8">
            <h2 class="text-xl font-extrabold sm:text-2xl">
              {{ t('downloadPage.panelTitle', { platform: t('downloadPage.platforms.linux') }) }}
            </h2>
            <p class="mt-1 text-sm text-ink/60">
              {{ t('downloadPage.requirements.linux') }}
            </p>

            <ChoiceGroup
              v-model="distro"
              class="mt-6"
              :options="distroOptions"
              :legend="t('downloadPage.chooseDistro')"
              @update:model-value="syncUrl"
            />

            <div class="mt-6 border-t border-white/10">
              <div
                v-for="key in GUIDE_DISTROS"
                :key="key"
                data-panel
                :hidden="hiddenUnless(distro === key)"
                @beforematch="reveal('linux', key)"
              >
                <div class="pt-6">
                  <DownloadGuide
                    :title="t(`downloadPage.distros.${key}`)"
                    :requirement="t(`downloadPage.requirements.${key}`)"
                    platform="linux"
                    :links="linksFor('linux', distroKind[key])"
                    :steps="stepsFor(key)"
                    :guide-to="localePath(`/docs/linux-${key}`)"
                    :install-command="installCommand(key)"
                    :install-script-url="installScriptUrl(key)"
                    :release-url="releaseUrl"
                    heading-tag="h3"
                  />
                </div>
              </div>

              <div
                data-panel
                :hidden="hiddenUnless(distro === 'all')"
                @beforematch="reveal('linux', 'all')"
              >
                <div class="pt-6">
                  <h3 class="text-lg font-extrabold sm:text-xl">
                    {{ t('downloadPage.allPackages.title') }}
                  </h3>
                  <p class="mt-1 text-sm text-ink/60">
                    {{ t('downloadPage.allPackages.hint') }}
                  </p>
                  <ul class="mt-5 grid gap-2">
                    <li v-for="link in linuxDownloads" :key="`${link.kind}-${link.arch}`">
                      <a
                        :href="link.url"
                        class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-bg/60 px-4 py-3 text-sm font-semibold transition-colors duration-200 hover:bg-bg"
                        :target="link.direct ? undefined : '_blank'"
                        :rel="link.direct ? 'noopener' : 'noopener noreferrer'"
                      >
                        <span class="flex min-w-0 items-center gap-2">
                          <Icon
                            name="ri:download-2-line"
                            class="text-xl shrink-0 text-primary"
                            aria-hidden="true"
                          />
                          <span>{{ t(`downloadPage.assets.${link.kind}`) }}</span>
                          <span
                            v-if="archLabel(link.arch, 'linux')"
                            class="rounded-md bg-surface px-1.5 py-0.5 text-xs text-ink/75"
                          >
                            {{ archLabel(link.arch, 'linux') }}
                          </span>
                        </span>
                        <span class="text-xs text-ink/55">
                          {{ link.direct ? formatSize(link.size) ?? link.name : t('downloadPage.viewOnGithub') }}
                        </span>
                      </a>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section
      id="companion"
      class="card mt-10 scroll-mt-24 p-5 sm:mt-12 sm:p-8"
      aria-labelledby="companion-heading"
    >
      <div class="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-6">
        <span
          class="grid size-14 shrink-0 place-items-center rounded-2xl bg-primary/15 text-primary"
        >
          <Icon name="ri:remote-control-line" class="text-[1.75rem]" aria-hidden="true" />
        </span>

        <div class="min-w-0 flex-1">
          <p class="text-xs font-bold tracking-wide text-ink/55 uppercase">
            {{ t('downloadPage.companion.eyebrow') }}
          </p>
          <div class="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 id="companion-heading" class="text-xl font-extrabold sm:text-2xl">
              {{ t('downloadPage.companion.title') }}
            </h2>
            <span
              v-if="companion.release.value"
              class="text-sm font-semibold text-ink/60"
            >
              {{ t('downloadPage.version', { version: companion.release.value.tag }) }}
              <template v-if="formatDate(companion.release.value.publishedAt)">
                · {{ formatDate(companion.release.value.publishedAt) }}
              </template>
            </span>
          </div>
          <p class="mt-2 max-w-2xl leading-relaxed text-ink/75">
            {{ t('downloadPage.companion.description') }}
          </p>

          <div class="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            <a
              :href="companion.downloadUrl.value"
              class="btn-download w-full justify-start rounded-2xl px-5 text-left sm:w-auto"
              rel="noopener"
            >
              <Icon
                name="ri:download-2-line"
                class="text-2xl shrink-0"
                aria-hidden="true"
              />
              <span class="grid">
                <span class="leading-tight">
                  {{ t('downloadPage.cta.companion') }}
                </span>
                <span class="text-xs leading-tight font-semibold opacity-75">
                  {{ ['.tgz', formatSize(companion.release.value?.size ?? null)].filter(Boolean).join(' · ') }}
                </span>
              </span>
            </a>
            <NuxtLink
              :to="localePath('/docs/remote-control')"
              class="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
            >
              {{ t('downloadPage.companion.guide') }}
              <Icon name="ri:arrow-right-line" aria-hidden="true" />
            </NuxtLink>
            <a
              :href="companion.repoUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
            >
              {{ t('downloadPage.companion.source') }}
              <Icon name="ri:external-link-line" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </section>

    <section class="accordion mt-10 sm:mt-12" aria-labelledby="older-heading">
      <div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="older-heading" class="text-xl font-bold text-primary">
          {{ t('downloadPage.older') }}
        </h2>
        <a
          :href="releasesPageUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
        >
          {{ t('downloadPage.allReleases') }}
          <Icon name="ri:external-link-line" aria-hidden="true" />
        </a>
      </div>

      <p v-if="loading" class="text-ink/60" role="status">
        {{ t('downloadPage.loading') }}
      </p>
      <p v-else-if="!older.length" class="text-ink/60">
        {{ error ? t('downloadPage.error') : t('downloadPage.olderEmpty') }}
      </p>

      <details v-for="release in older" :key="release.tag">
        <summary>
          <span class="text-base font-extrabold">{{ release.tag }}</span>
          <span
            v-if="release.prerelease"
            class="rounded-md bg-bg/70 px-1.5 py-0.5 text-xs font-semibold text-ink/70"
          >
            {{ t('downloadPage.prerelease') }}
          </span>
          <span
            v-if="formatDate(release.publishedAt)"
            class="text-sm text-ink/55"
          >
            {{ t('downloadPage.published', { date: formatDate(release.publishedAt) }) }}
          </span>
        </summary>

        <div class="px-5 pt-1 pb-5">
          <dl
            v-if="release.assets.length"
            class="grid gap-x-6 gap-y-3 sm:grid-cols-[8rem_minmax(0,1fr)]"
          >
            <template
              v-for="group in platformGroups(release)"
              :key="group.platform"
            >
              <dt class="flex items-center gap-2 text-sm font-bold text-ink/80 sm:pt-1.5">
                <Icon
                  :name="platformIcons[group.platform]"
                  class="text-base shrink-0"
                  aria-hidden="true"
                />
                {{ t(`downloadPage.platforms.${group.platform}`) }}
              </dt>
              <dd class="flex flex-wrap gap-2">
                <a
                  v-for="asset in group.assets"
                  :key="asset.url"
                  :href="asset.url"
                  class="rounded-full bg-bg/60 px-3 py-1.5 text-sm font-semibold transition-colors duration-200 hover:bg-bg hover:text-primary"
                  rel="noopener"
                >
                  {{ assetLabel(asset) }}
                </a>
              </dd>
            </template>
          </dl>
          <a
            :href="release.htmlUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
          >
            {{ t('downloadPage.releaseNotes') }}
            <Icon name="ri:external-link-line" aria-hidden="true" />
          </a>
        </div>
      </details>
    </section>
  </div>
</template>
