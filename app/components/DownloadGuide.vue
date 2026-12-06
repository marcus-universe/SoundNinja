<script setup lang="ts">
import type { DownloadLink, OsKey } from '~/composables/useReleases'

export interface GuideStep {
  text: string
  code?: string
}

const props = withDefaults(
  defineProps<{
    title: string
    requirement: string
    platform: OsKey
    links: DownloadLink[]
    steps: GuideStep[]
    /** Route of the full docs guide. */
    guideTo: string
    /** Release page, used when a file has no direct link. */
    releaseUrl: string
    /** One-line terminal install, shown next to the package downloads. */
    installCommand?: string
    /** The script that command runs, so people can read it first. */
    installScriptUrl?: string
    headingTag?: 'h2' | 'h3'
  }>(),
  { headingTag: 'h2' },
)

const { t, locale } = useI18n()

function archLabel(link: DownloadLink) {
  if (!link.arch) return null
  if (props.platform === 'mac') {
    return t(`downloadPage.arch.${link.arch === 'arm64' ? 'appleSilicon' : 'intel'}`)
  }
  return t(`downloadPage.arch.${link.arch}`)
}

function sizeLabel(bytes: number | null) {
  if (!bytes) return null
  const mega = bytes >= 1024 * 1024
  return new Intl.NumberFormat(locale.value, {
    style: 'unit',
    unit: mega ? 'megabyte' : 'kilobyte',
    maximumFractionDigits: mega ? 1 : 0,
  }).format(bytes / (mega ? 1024 * 1024 : 1024))
}

function meta(link: DownloadLink) {
  return [archLabel(link), sizeLabel(link.size)].filter(Boolean).join(' · ')
}

const installId = useId()

const directLinks = computed(() => props.links.filter((l) => l.direct))
</script>

<template>
  <div class="grid gap-6">
    <header class="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
      <div class="min-w-0">
        <component
          :is="headingTag"
          class="font-extrabold"
          :class="headingTag === 'h2' ? 'text-xl sm:text-2xl' : 'text-lg sm:text-xl'"
        >
          {{ title }}
        </component>
        <p class="mt-1 text-sm text-ink/60">{{ requirement }}</p>
      </div>
      <NuxtLink
        :to="guideTo"
        class="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
      >
        {{ t('downloadPage.fullGuide') }}
        <Icon name="ri:arrow-right-line" aria-hidden="true" />
      </NuxtLink>
    </header>

    <ul v-if="directLinks.length" class="flex flex-wrap gap-3">
      <li
        v-for="(link, index) in directLinks"
        :key="link.url"
        class="w-full sm:w-auto"
      >
        <a
          :href="link.url"
          class="w-full justify-start rounded-2xl px-5 text-left"
          :class="index === 0 ? 'btn-primary' : 'btn-download'"
          rel="noopener"
        >
          <Icon
            name="ri:download-2-line"
            class="text-2xl shrink-0"
            aria-hidden="true"
          />
          <span class="grid">
            <span class="leading-tight">
              {{ t(`downloadPage.cta.${link.kind}`) }}
            </span>
            <span
              v-if="meta(link)"
              class="text-xs leading-tight font-semibold opacity-75"
            >
              {{ meta(link) }}
            </span>
          </span>
        </a>
      </li>
    </ul>
    <!-- Versioned file names (Arch packages) need the API; link the release until it answers. -->
    <div v-else>
      <p v-if="!links.length" class="mb-3 text-sm text-ink/70">
        {{ t('downloadPage.noAsset') }}
      </p>
      <a
        :href="releaseUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="btn-download w-full rounded-2xl px-5 sm:w-auto"
      >
        <Icon
          name="ri:external-link-line"
          class="text-xl shrink-0"
          aria-hidden="true"
        />
        {{ t('downloadPage.viewOnGithub') }}
      </a>
    </div>

    <section v-if="installCommand" class="min-w-0" :aria-labelledby="installId">
      <div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <component
          :is="headingTag === 'h2' ? 'h3' : 'h4'"
          :id="installId"
          class="flex items-center gap-2 font-bold"
        >
          <Icon name="ri:terminal-box-line" class="text-xl text-primary" aria-hidden="true" />
          {{ t('downloadPage.oneLine.title') }}
        </component>
        <a
          v-if="installScriptUrl"
          :href="installScriptUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
        >
          {{ t('downloadPage.oneLine.viewScript') }}
          <Icon name="ri:external-link-line" aria-hidden="true" />
        </a>
      </div>
      <CodeBlock :code="installCommand" />
      <p class="mt-2 text-sm text-ink/60">{{ t('downloadPage.oneLine.hint') }}</p>
    </section>

    <ol class="steps">
      <li v-for="(step, index) in steps" :key="index">
        <p class="leading-relaxed text-ink/85">{{ step.text }}</p>
        <CodeBlock v-if="step.code" :code="step.code" />
      </li>
    </ol>
  </div>
</template>
