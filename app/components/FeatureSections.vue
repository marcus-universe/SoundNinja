<script setup lang="ts">
const { t } = useI18n()
const localePath = useLocalePath()

// Each with a picture in `public/screenshots`; the themes have a carousel.
const FEATURES = {
  tabs: 'tabs.webp',
  search: 'search.webp',
  remote: 'remote.webp',
  folders: 'folders.webp',
  themes: null,
  recording: 'recording.webp',
  performance: 'performance.webp',
  opensource: 'opensource.svg',
}

const REMOTE_WAYS = {
  browser: 'ri:smartphone-line',
  companion: 'ri:layout-grid-fill',
  midi: 'ri:sound-module-line',
  hotkeys: 'ri:keyboard-box-line',
  api: 'ri:code-s-slash-line',
}

const LICENSE_URL =
  'https://github.com/marcus-universe/SoundNinja/blob/main/LICENSE'

const features = computed(() =>
  Object.entries(FEATURES).map(([key, file], index) => ({
    key,
    title: t(`features.items.${key}.title`),
    description: t(`features.items.${key}.description`),
    image: file && `/screenshots/${file}`,
    alt: t(key === 'remote' ? 'features.items.remote.alt' : `features.items.${key}.title`),
    imageRight: index % 2 === 0,
    licenseLink:
      key === 'opensource' ? t('features.items.opensource.licenseLink') : null,
  })),
)
</script>

<template>
  <section
    id="features"
    class="relative pt-8 pb-16 sm:pt-10 sm:pb-24"
    :aria-label="t('nav.features')"
  >
    <article
      v-for="feature in features"
      :key="feature.key"
      class="px-4 py-16 first:pt-8 sm:px-6 sm:py-20 sm:first:pt-10"
    >
      <div v-if="!feature.image" class="mx-auto max-w-6xl">
        <div class="mx-auto max-w-2xl text-center">
          <h3 class="text-2xl font-extrabold text-primary sm:text-3xl">
            {{ feature.title }}
          </h3>
          <p class="mt-3 text-base text-ink/80 sm:text-lg">
            {{ feature.description }}
          </p>
        </div>
        <ThemeCarousel class="-mx-4 mt-8 sm:mx-0" />
      </div>
      <div
        v-else
        class="mx-auto grid max-w-6xl items-center gap-8 md:grid-cols-2 md:gap-12 lg:gap-16"
      >
        <div
          class="order-1"
          :class="feature.imageRight ? 'md:order-1' : 'md:order-2'"
        >
          <h3 class="text-2xl font-extrabold text-primary sm:text-3xl">
            {{ feature.title }}
          </h3>
          <p class="mt-3 text-base text-ink/80 sm:text-lg">
            {{ feature.description }}
          </p>
          <template v-if="feature.key === 'remote'">
            <ul class="mt-5 space-y-2.5">
              <li
                v-for="(icon, way) in REMOTE_WAYS"
                :key="way"
                class="flex items-center gap-3 font-semibold text-ink/90"
              >
                <Icon :name="icon" class="shrink-0 text-xl text-primary" aria-hidden="true" />
                {{ t(`features.items.remote.ways.${way}`) }}
              </li>
            </ul>
            <p class="mt-6 flex flex-wrap gap-x-6 gap-y-2">
              <NuxtLink
                v-for="(label, page) in { 'remote-control': 'setup', midi: 'setupMidi' }"
                :key="page"
                :to="localePath(`/docs/${page}`)"
                class="inline-flex items-center gap-1 font-semibold text-primary underline-offset-4 hover:underline"
              >
                {{ t(`features.items.remote.${label}`) }}
                <span aria-hidden="true">→</span>
              </NuxtLink>
            </p>
          </template>
          <a
            v-if="feature.licenseLink"
            :href="LICENSE_URL"
            target="_blank"
            rel="noopener noreferrer"
            class="mt-4 inline-flex items-center gap-1 font-semibold text-primary underline-offset-4 hover:underline"
          >
            {{ feature.licenseLink }}
            <span aria-hidden="true">→</span>
          </a>
        </div>

        <div
          class="order-2 overflow-hidden rounded-3xl bg-surface shadow-lg"
          :class="feature.imageRight ? 'md:order-2' : 'md:order-1'"
        >
          <AppShot
            :src="feature.image"
            :alt="feature.alt"
            :width="1280"
            :height="720"
          />
        </div>
      </div>
    </article>
  </section>
</template>
