<script setup lang="ts">
interface DocsNavPage {
  path: string
  title: string
  /** Stem of the page this one is nested under, e.g. `installation`. */
  parent?: string
}

const props = defineProps<{
  pages: DocsNavPage[]
  activePath: string
}>()

const { t } = useI18n()
const localePath = useLocalePath()

const open = ref(false)
const listId = useId()

function stem(path: string) {
  return path.replace(/^\//, '')
}

function docsTo(path: string) {
  return stem(path) === 'overview'
    ? localePath('/docs')
    : localePath(`/docs/${stem(path)}`)
}

function isActive(path: string) {
  return path === props.activePath
}

/** Top-level pages in order, each with the pages nested under it. */
const tree = computed(() =>
  props.pages
    .filter((page) => !page.parent)
    .map((page) => ({
      ...page,
      children: props.pages.filter((child) => child.parent === stem(page.path)),
    })),
)

/** The section the current page sits in: its own stem, or its parent's. */
const activeSection = computed(() => {
  const page = props.pages.find((item) => isActive(item.path))
  return page ? (page.parent ?? stem(page.path)) : null
})

// Sections the reader opened or closed by hand. Anything not listed follows
// the current page, so the section you are reading in is open.
const toggled = ref<Record<string, boolean>>({})

function isExpanded(path: string) {
  return toggled.value[stem(path)] ?? activeSection.value === stem(path)
}

function toggle(path: string) {
  toggled.value[stem(path)] = !isExpanded(path)
}

// Arriving in a section always shows it, even if it was closed earlier.
watch(activeSection, (section) => {
  if (section) delete toggled.value[section]
})

const activeTitle = computed(
  () => props.pages.find((page) => isActive(page.path))?.title ?? '',
)
</script>

<template>
  <nav class="card p-3 lg:sticky lg:top-24 lg:p-4" :aria-label="t('docsPage.title')">
    <!-- Small screens: the topic list folds away behind the current page title. -->
    <button
      type="button"
      class="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors duration-200 hover:bg-surface-hover lg:hidden"
      :aria-expanded="open"
      :aria-controls="listId"
      @click="open = !open"
    >
      <span class="min-w-0">
        <span class="block text-xs font-bold tracking-wide text-ink/50 uppercase">
          {{ t('docsPage.onThisPage') }}
        </span>
        <span class="block truncate font-bold text-ink">{{ activeTitle }}</span>
      </span>
      <Icon
        name="ri:arrow-down-s-line"
        class="text-2xl shrink-0 text-ink/60 transition-transform duration-200"
        :class="{ 'rotate-180': open }"
        aria-hidden="true"
      />
    </button>

    <p class="mb-3 hidden px-3 text-xs font-bold tracking-wide text-ink/50 uppercase lg:block">
      {{ t('docsPage.title') }}
    </p>

    <ul
      :id="listId"
      class="docs-nav grid gap-1 max-lg:mt-2"
      :class="{ 'max-lg:hidden': !open }"
    >
      <li v-for="item in tree" :key="item.path">
        <div class="docs-nav-row">
          <NuxtLink
            :to="docsTo(item.path)"
            :aria-current="isActive(item.path) ? 'page' : undefined"
          >
            {{ item.title }}
          </NuxtLink>
          <!-- A separate button: the title stays a link to the section page. -->
          <button
            v-if="item.children.length"
            type="button"
            class="docs-nav-toggle"
            :aria-expanded="isExpanded(item.path)"
            :aria-controls="`${listId}-${stem(item.path)}`"
            :aria-label="t('docsPage.toggleSection', { title: item.title })"
            @click="toggle(item.path)"
          >
            <Icon name="ri:arrow-down-s-line" aria-hidden="true" />
          </button>
        </div>

        <ul
          v-if="item.children.length"
          v-show="isExpanded(item.path)"
          :id="`${listId}-${stem(item.path)}`"
          class="docs-nav-children"
        >
          <li v-for="child in item.children" :key="child.path">
            <NuxtLink
              :to="docsTo(child.path)"
              :aria-current="isActive(child.path) ? 'page' : undefined"
            >
              {{ child.title }}
            </NuxtLink>
          </li>
        </ul>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
.docs-nav a {
  position: relative;
  display: block;
  border-radius: 0.75rem;
  padding: 0.5rem 0.75rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: color-mix(in srgb, var(--color-ink) 80%, transparent);
  transition:
    color 200ms,
    background-color 200ms;
}

.docs-nav-row {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.docs-nav-row a {
  flex: 1;
  min-inline-size: 0;
}

.docs-nav-toggle {
  display: grid;
  flex: none;
  place-items: center;
  inline-size: 2.25rem;
  block-size: 2.25rem;
  border-radius: 0.75rem;
  font-size: 1.25rem;
  color: color-mix(in srgb, var(--color-ink) 60%, transparent);
  cursor: pointer;
  transition:
    color 200ms,
    background-color 200ms;
}

.docs-nav-toggle:hover {
  background: var(--color-surface-hover);
  color: var(--color-ink);
}

.docs-nav-toggle .iconify {
  transition: rotate 200ms;
}

.docs-nav-toggle[aria-expanded='false'] .iconify {
  rotate: -90deg;
}

@media (prefers-reduced-motion: reduce) {
  .docs-nav-toggle .iconify {
    transition: none;
  }
}

.docs-nav a:hover {
  background: var(--color-surface-hover);
  color: var(--color-ink);
}

/* Current page: tint plus a bar, never color alone. */
.docs-nav a[aria-current='page'] {
  background: color-mix(in srgb, var(--color-primary) 15%, transparent);
  color: var(--color-primary);
}

.docs-nav a[aria-current='page']::before {
  content: '';
  position: absolute;
  inset-block: 0.5rem;
  inset-inline-start: 0;
  border-inline-start: 3px solid var(--color-primary);
  border-radius: 9999px;
}

.docs-nav-children {
  display: grid;
  gap: 0.125rem;
  margin-block: 0.25rem;
  margin-inline-start: 0.75rem;
  border-inline-start: 1px solid rgb(255 255 255 / 0.1);
  padding-inline-start: 0.5rem;
}

.docs-nav-children a {
  padding-block: 0.375rem;
  font-size: 0.8125rem;
}
</style>
