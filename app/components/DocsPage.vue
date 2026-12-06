<script setup lang="ts">
import type { Collections } from '@nuxt/content'

const { t, locale } = useI18n()
const localePath = useLocalePath()
const route = useRoute()

const contentPath = computed(() => {
  const raw = route.params.slug
  if (!raw || raw === '') return '/overview'
  return `/${String(raw)}`
})

function collectionName(code: string) {
  return (`content_${code}`) as keyof Collections
}

const { data: page } = await useAsyncData(
  () => `docs-page-${locale.value}-${contentPath.value}`,
  async () => {
    const content = await queryCollection(collectionName(locale.value))
      .path(contentPath.value)
      .first()

    if (!content && locale.value !== 'en') {
      return await queryCollection('content_en').path(contentPath.value).first()
    }

    return content
  },
  { watch: [locale, contentPath] },
)

const { data: navPages } = await useAsyncData(
  () => `docs-nav-${locale.value}`,
  async () => {
    let items = await queryCollection(collectionName(locale.value)).all()
    if ((!items || items.length === 0) && locale.value !== 'en') {
      items = await queryCollection('content_en').all()
    }
    return [...(items ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  },
  { watch: [locale] },
)

function docsTo(path: string) {
  const stem = path.replace(/^\//, '')
  return stem === 'overview' ? localePath('/docs') : localePath(`/docs/${stem}`)
}

/** Neighbours in sidebar order, for the pager under the article. */
const pager = computed(() => {
  const pages = navPages.value ?? []
  const index = pages.findIndex((item) => item.path === contentPath.value)
  if (index === -1) return { previous: null, next: null }
  return {
    previous: pages[index - 1] ?? null,
    next: pages[index + 1] ?? null,
  }
})

useHead(() => ({
  title: page.value?.title
    ? `${page.value.title} — SoundNinja`
    : `${t('docsPage.title')} — SoundNinja`,
  meta: page.value?.description
    ? [{ name: 'description', content: page.value.description }]
    : [],
}))
</script>

<template>
  <div class="mx-auto max-w-6xl px-4 pt-20 pb-16 sm:px-6 sm:pt-28">
    <div class="lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start lg:gap-8">
      <DocsSidebar :pages="navPages ?? []" :active-path="contentPath" />

      <div class="mt-4 min-w-0 lg:mt-0">
        <article class="card docs-prose p-6 sm:p-8">
          <ContentRenderer v-if="page" :value="page" />
          <p v-else class="text-ink/80">
            {{ t('docsPage.notFound') }}
          </p>
        </article>

        <nav
          v-if="pager.previous || pager.next"
          class="mt-4 grid gap-3 sm:grid-cols-2"
          :aria-label="t('docsPage.pager')"
        >
          <NuxtLink
            v-if="pager.previous"
            :to="docsTo(pager.previous.path)"
            class="card group flex items-center gap-3 px-5 py-4 transition-colors duration-200 hover:bg-surface-hover"
          >
            <Icon
              name="ri:arrow-left-line"
              class="text-xl shrink-0 text-primary"
              aria-hidden="true"
            />
            <span class="min-w-0">
              <span class="block text-xs font-bold tracking-wide text-ink/50 uppercase">
                {{ t('docsPage.previous') }}
              </span>
              <span class="block truncate font-bold">{{ pager.previous.title }}</span>
            </span>
          </NuxtLink>
          <NuxtLink
            v-if="pager.next"
            :to="docsTo(pager.next.path)"
            class="card group flex items-center justify-end gap-3 px-5 py-4 text-right transition-colors duration-200 hover:bg-surface-hover sm:col-start-2"
          >
            <span class="min-w-0">
              <span class="block text-xs font-bold tracking-wide text-ink/50 uppercase">
                {{ t('docsPage.next') }}
              </span>
              <span class="block truncate font-bold">{{ pager.next.title }}</span>
            </span>
            <Icon
              name="ri:arrow-right-line"
              class="text-xl shrink-0 text-primary"
              aria-hidden="true"
            />
          </NuxtLink>
        </nav>
      </div>
    </div>
  </div>
</template>
