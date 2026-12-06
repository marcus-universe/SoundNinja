<script setup lang="ts">
const { t } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const config = useRuntimeConfig()
const base = computed(() => {
  const b = config.app.baseURL || '/'
  return b.endsWith('/') ? b : `${b}/`
})

const header = ref<HTMLElement | null>(null)
const inner = ref<HTMLElement | null>(null)
const menu = ref<HTMLElement | null>(null)

function trimSlash(path: string) {
  return path.length > 1 ? path.replace(/\/$/, '') : path
}

const currentPath = computed(() => trimSlash(route.path))

/** `page` for the link whose section is open, so CSS and screen readers agree. */
function current(section: 'docs' | 'download') {
  const target = trimSlash(localePath(`/${section}`))
  const active =
    section === 'docs'
      ? currentPath.value === target || currentPath.value.startsWith(`${target}/`)
      : currentPath.value === target
  return active ? 'page' : undefined
}

function isOpen(list: HTMLElement) {
  try {
    return list.matches(':popover-open')
  } catch {
    return false
  }
}

function closeMenu() {
  const list = menu.value
  if (list && list.hasAttribute('popover') && isOpen(list)) list.hidePopover()
}

// A click on a link does not light-dismiss the popover, and the header
// survives client-side navigation: close the menu ourselves.
watch(() => route.fullPath, closeMenu)

let lastCollapsedWidth = 0

/**
 * No hard-coded breakpoint: show the links inline whenever the whole row
 * fits, so a longer translation or bigger text collapses it by itself.
 */
function syncLayout() {
  const head = header.value
  const row = inner.value
  const list = menu.value
  if (!head || !row || !list) return

  const width = head.clientWidth
  const wasWide = head.hasAttribute('data-wide')
  // While collapsed, only re-measure once the header has grown. Switching
  // to inline just to measure on every shrink makes the layout thrash.
  if (head.hasAttribute('data-ready') && !wasWide && width <= lastCollapsedWidth) {
    return
  }

  // An open popover sits in the top layer, outside the row: close it to
  // measure, and reopen it below if the layout stays collapsed.
  const wasOpen = list.hasAttribute('popover') && isOpen(list)
  if (wasOpen) list.hidePopover()

  head.setAttribute('data-measuring', '')
  head.setAttribute('data-wide', '')
  const fits = row.scrollWidth <= row.clientWidth

  if (fits) {
    // Inline links are plain navigation, not a popover.
    list.removeAttribute('popover')
  } else {
    head.removeAttribute('data-wide')
    list.setAttribute('popover', 'auto')
    lastCollapsedWidth = width
    if (wasOpen) list.showPopover()
  }

  head.setAttribute('data-ready', '')
  requestAnimationFrame(() => head.removeAttribute('data-measuring'))
}

onMounted(async () => {
  // Popover is not Baseline widely available yet: polyfill only when missing.
  if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
    await import('@oddbird/popover-polyfill')
  }

  syncLayout()

  // Fonts loading and translated labels change the row width too.
  const observer = new ResizeObserver(syncLayout)
  if (header.value) observer.observe(header.value)
  if (menu.value) observer.observe(menu.value)
  onBeforeUnmount(() => observer.disconnect())
})
</script>

<template>
  <header
    ref="header"
    class="site-header fixed top-0 right-0 left-0 z-50 border-b border-white/5 bg-bg/80 backdrop-blur-md"
  >
    <div
      ref="inner"
      class="header-inner mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:h-16 sm:px-6"
    >
      <NuxtLink
        :to="localePath('/')"
        class="flex items-center gap-2 text-lg font-extrabold uppercase tracking-tight text-ink transition-colors hover:text-primary sm:text-xl"
      >
        <img
          :src="`${base}assets/Logo_Icon.svg`"
          :alt="t('hero.logoAlt')"
          width="40"
          height="32"
          class="h-8 w-auto sm:h-9"
        />
        Sound Ninja
      </NuxtLink>

      <div class="header-end flex items-center gap-2 sm:gap-3">
        <nav class="site-nav" :aria-label="t('nav.primary')">
          <button
            class="menu-button cursor-pointer items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-sm font-bold text-ink transition-colors hover:bg-surface-hover"
            type="button"
            popovertarget="site-menu"
            popovertargetaction="toggle"
            aria-controls="site-menu"
          >
            <Icon name="ri:menu-line" class="text-base" aria-hidden="true" />
            <span>{{ t('nav.menu') }}</span>
          </button>

          <ul id="site-menu" ref="menu" class="site-menu" popover="auto">
            <li>
              <!-- An in-page anchor is never the current page, even on the home route. -->
              <NuxtLink
                :to="{ path: localePath('/'), hash: '#features' }"
                :aria-current="undefined"
              >
                {{ t('nav.features') }}
              </NuxtLink>
            </li>
            <li>
              <NuxtLink :to="localePath('/docs')" :aria-current="current('docs')">
                {{ t('nav.docs') }}
              </NuxtLink>
            </li>
            <li>
              <a
                href="https://github.com/marcus-universe/SoundNinja"
                target="_blank"
                rel="noopener noreferrer"
              >
                {{ t('nav.github') }}
              </a>
            </li>
            <li>
              <NuxtLink
                :to="localePath('/download')"
                class="nav-cta"
                :aria-current="current('download')"
              >
                {{ t('nav.download') }}
              </NuxtLink>
            </li>
          </ul>
        </nav>

        <LanguageSwitcher />
      </div>
    </div>
  </header>
</template>
