<template>
  <div ref="rootEl" class="searchBar" role="search" @keydown="onKeydown">
    <div
      class="searchBar__field"
      :class="{ 'searchBar__field--up': up }"
      :data-owns-keys="listOpen || undefined"
      @focusout="onFocusOut"
    >
      <label class="visually-hidden" :for="inputId">{{ $t('navbar.search') }}</label>
      <input
        :id="inputId"
        ref="inputEl"
        :value="appStore.Searchbar.SearchbarContent"
        type="search"
        class="searchBar__input"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="listOpen"
        :aria-controls="listOpen ? listId : undefined"
        :aria-activedescendant="listOpen && highlight >= 0 ? optionId(highlight) : undefined"
        :placeholder="$t('navbar.search')"
        enterkeyhint="search"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        @input="onInput"
        @click="openList"
      >
      <div class="searchBar__actions">
        <button
          v-if="appStore.Searchbar.SearchbarContent"
          type="button"
          class="searchBar__btn"
          :aria-label="$t('navbar.clearSearch')"
          :title="$t('navbar.clearSearch')"
          @click="clearText"
        >
          <span class="searchBar__x" aria-hidden="true">×</span>
        </button>
        <SpeechButton ref="speechEl" @text="onSpoken" />
        <button
          type="button"
          class="searchBar__btn searchBar__btn--filter"
          :class="{ 'is-on': appStore.filterPanelOpen }"
          :aria-label="$t('filter.title')"
          :title="$t('filter.title')"
          :aria-expanded="appStore.filterPanelOpen"
          @click="appStore.setFilterPanelOpen(!appStore.filterPanelOpen)"
        >
          <Icons icon="filter" custom-class="searchBar__icon" />
          <span v-if="chips.length" class="searchBar__count" aria-hidden="true">{{ chips.length }}</span>
        </button>
      </div>

      <!-- The focus stays in the field while the arrow keys move the
           highlight; a press on the list must not take it away. -->
      <div
        v-if="listOpen"
        :id="listId"
        class="searchBar__list"
        role="listbox"
        :aria-label="$t('filter.suggestions')"
        @pointerdown.prevent
      >
        <div
          v-for="(item, at) in suggestions"
          :id="optionId(at)"
          :key="item.kind + item.value"
          class="searchBar__option"
          :class="{ 'is-key': at === highlight }"
          role="option"
          :aria-selected="at === highlight"
          @pointermove="highlight = at"
          @click="pick(item)"
        >
          <span
            v-if="item.kind === 'tag'"
            class="tag-chip__dot"
            :style="{ '--tag-color': item.color }"
          />
          <span class="searchBar__option-text">{{ item.label }}</span>
          <span class="searchBar__option-kind">{{ kindLabel(item.kind) }}</span>
        </div>
      </div>
    </div>

    <ul v-if="chips.length" class="searchBar__chips" role="list" :aria-label="$t('filter.active')">
      <li v-for="chip in chips" :key="chip.key">
        <button
          type="button"
          class="tag-chip is-on"
          :style="chip.color ? { '--tag-color': chip.color } : undefined"
          :aria-label="$t('filter.remove', { name: chip.label })"
          @click="chip.remove()"
        >
          <span v-if="chip.color" class="tag-chip__dot" />
          <span class="tag-chip__name">{{ chip.label }}</span>
          <span class="tag-chip__x" aria-hidden="true">×</span>
        </button>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
/**
 * The search field over the board, with suggestions out of the project while
 * typing and the filters that are on as chips below.
 *
 * It is a combobox in the ARIA sense, but one for free text: what is typed
 * filters the board at once, nothing is highlighted until an arrow key or
 * the pointer does it, and Enter without a highlight only closes the list.
 */
import { suggest, type Suggestion } from '~/utils/boardFilter'

const appStore = useAppStore()
const projectStore = useProjectStore()
const { t } = useI18n()

const inputId = useId()
const listId = useId()
const rootEl = ref<HTMLElement | null>(null)
const inputEl = ref<HTMLInputElement | null>(null)
const speechEl = ref<{ cancel: () => boolean } | null>(null)
const wanted = ref(false)
const up = ref(false)
const highlight = ref(-1)

const suggestions = computed<Suggestion[]>(() => (wanted.value
  ? suggest(projectStore.configFile.files ?? [], projectStore.configFile.tags ?? [], {
      text: appStore.Searchbar.SearchbarContent,
      tagIds: appStore.selectedTagIds,
      types: appStore.selectedFileTypes,
    })
  : []))
const listOpen = computed(() => suggestions.value.length > 0)
watch(suggestions, () => { highlight.value = -1 })

const optionId = (at: number) => `${listId}-${at}`

function kindLabel(kind: Suggestion['kind']): string {
  if (kind === 'tag') return t('filter.kindTag')
  if (kind === 'type') return t('filter.kindType')
  return kind === 'word' ? t('filter.kindWord') : t('filter.kindSound')
}

/** The filters that are on, in one row: a press takes one off. */
const chips = computed(() => {
  const tags = new Map((projectStore.configFile.tags ?? []).map((tag) => [tag.id, tag]))
  return [
    ...appStore.selectedTagIds.flatMap((id) => {
      const tag = tags.get(id)
      return tag
        ? [{ key: `tag:${id}`, label: tag.name, color: tag.color, remove: () => appStore.toggleSelectedTag(id) }]
        : []
    }),
    ...appStore.selectedFileTypes.map((type) => ({
      key: `type:${type}`, label: type.toUpperCase(), color: '', remove: () => appStore.toggleFileType(type),
    })),
  ]
})

function openList() {
  wanted.value = true
  // At the bottom of the window (the phone layout) the list opens upward.
  const field = inputEl.value?.getBoundingClientRect()
  up.value = !!field && field.bottom > window.innerHeight * 0.6
}

function onInput(e: Event) {
  // Typing after all: what is still being recognized must not overwrite it.
  speechEl.value?.cancel()
  appStore.setSearchText((e.target as HTMLInputElement).value)
  openList()
}

function clearText() {
  appStore.setSearchText('')
  wanted.value = false
  inputEl.value?.focus()
}

function onSpoken(text: string) {
  appStore.setSearchText(text)
  inputEl.value?.focus()
  openList()
}

function pick(item: Suggestion) {
  wanted.value = false
  if (item.kind === 'word' || item.kind === 'sound') {
    appStore.setSearchText(item.value)
    return
  }
  // The typed letters were only the way to the filter.
  appStore.setSearchText('')
  if (item.kind === 'tag') appStore.toggleSelectedTag(item.value)
  else appStore.toggleFileType(item.value)
}

function onFocusOut(e: FocusEvent) {
  if (e.relatedTarget instanceof Node && rootEl.value?.contains(e.relatedTarget)) return
  wanted.value = false
}

function onKeydown(e: KeyboardEvent) {
  // Keys that choose a character in an input method are not for the list.
  // Safari reports the last one as finished; 229 still gives it away.
  if (e.isComposing || e.keyCode === 229) return
  if (e.key === 'Escape') {
    if (speechEl.value?.cancel()) { /* only the listening ends */ }
    else if (listOpen.value) wanted.value = false
    else appStore.setSearchOpen(false)
  } else if (e.target !== inputEl.value) {
    return
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!listOpen.value) {
      openList()
      if (!listOpen.value) return
    }
    // One step past either end is the field itself: no highlight.
    const count = suggestions.value.length + 1
    const step = e.key === 'ArrowDown' ? 1 : -1
    highlight.value = ((highlight.value + 1 + step + count) % count) - 1
  } else if (e.key === 'Enter') {
    const item = listOpen.value ? suggestions.value[highlight.value] : undefined
    if (item) pick(item)
    else wanted.value = false
  } else {
    return
  }
  e.preventDefault()
  e.stopPropagation()
}

// The tabs make room for the chips below the field, however many rows they need.
let sizes: ResizeObserver | null = null
function setExtra(px: number) {
  document.documentElement.style.setProperty('--search-extra', `${px}px`)
}
onMounted(() => {
  // A frame later the slide-in has started and the field can take the focus.
  requestAnimationFrame(() => inputEl.value?.focus())
  sizes = new ResizeObserver(() => {
    const field = inputEl.value?.parentElement?.offsetHeight ?? 0
    setExtra(Math.max(0, (rootEl.value?.offsetHeight ?? 0) - field))
  })
  if (rootEl.value) sizes.observe(rootEl.value)
})
onBeforeUnmount(() => {
  sizes?.disconnect()
  setExtra(0)
})
</script>
