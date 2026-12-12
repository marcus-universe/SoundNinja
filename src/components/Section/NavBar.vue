<template>
  <div class="navbar flex_c_v" data-nav-region="navbar">
    <div class="iconContainer flex_c_v flex_space_evenly gap1">
      <QuickInfo
        class="nav-tip nav-tip--search"
        :text="$t('navbar.search')"
        :side="tipSide"
        :disabled="!tooltipsOn"
      >
        <button
          type="button"
          class="nav-btn"
          :aria-label="$t('navbar.search')"
          :aria-expanded="appStore.Searchbar.SearchbarActive"
          @click="IconClicked('search')"
        >
          <Icons
            icon="search"
            :custom-class="['icon', { active: appStore.Searchbar.SearchbarActive }]"
          />
        </button>
      </QuickInfo>

      <transition name="slideIn">
        <div
          v-if="appStore.Searchbar.SearchbarActive"
          class="searchBar flex_c_h align_c flex_start gap1"
        >
          <div class="searchBar__field">
            <input
              ref="searchInput"
              v-model="appStore.Searchbar.SearchbarContent"
              type="text"
              :placeholder="$t('navbar.search')"
              @input="projectStore.filterSounds(appStore.Searchbar.SearchbarContent)"
            >
            <button
              v-if="canClear"
              type="button"
              class="searchBar__clear"
              :title="$t('navbar.clearSearch')"
              @click="clearSearch"
            >
              <Icons icon="delete" custom-class="searchBar__clear-icon" />
            </button>
          </div>
          <div
            v-if="projectTags.length"
            ref="searchChips"
            class="searchBar__tags"
          >
            <button
              v-for="tag in projectTags"
              :key="tag.id"
              type="button"
              class="tag-chip"
              :class="{ 'is-on': appStore.selectedTagIds.includes(tag.id) }"
              :style="{ '--tag-color': tag.color }"
              @click="appStore.toggleSelectedTag(tag.id)"
            >
              <span class="tag-chip__dot" />
              {{ tag.name }}
            </button>
          </div>
        </div>
      </transition>

      <FilterPanel />

      <template v-for="navelm in navItems" :key="navelm">
        <QuickInfo
          class="nav-tip"
          :text="tipLabel(navelm)"
          :side="tipSide"
          :disabled="!tooltipsOn"
        >
          <button
            type="button"
            class="nav-btn"
            :class="{ 'filter-toggle': navelm === 'filter' }"
            :aria-label="tipLabel(navelm)"
            :aria-expanded="navExpanded(navelm)"
            :aria-haspopup="navelm === 'filter' ? undefined : 'dialog'"
            @click="IconClicked(navelm)"
          >
            <Icons :icon="navelm" :custom-class="navIconClass(navelm)" />
          </button>
        </QuickInfo>
      </template>

      <!-- Saving is the desktop's business: the phone UI has no project file. -->
      <ProjectStatus v-if="!isRemote" :tooltips="tooltipsOn" :side="tipSide" />

      <QuickInfo
        class="nav-tip nav-tip--multiselect"
        :text="$t('navbar.multiSelect')"
        :side="tipSide"
        :disabled="!tooltipsOn"
      >
        <button
          type="button"
          class="nav-btn"
          :aria-label="$t('navbar.multiSelect')"
          :aria-pressed="appStore.multiSelectActive"
          @click="IconClicked('check')"
        >
          <Icons
            :icon="appStore.multiSelectActive ? 'multiselect-active' : 'multiselect-inactive'"
            :custom-class="['icon', { active: appStore.multiSelectActive }]"
          />
        </button>
      </QuickInfo>
    </div>

    <ImportChooser @choose="onImportChoice" />
  </div>
</template>

<script setup>
import { pickAudioFilesAndPresent, pickFoldersAndPresent } from '~/utils/importDrop'
import { isRemote } from '~/utils/runtime'
import { BOARD_EVENTS } from '~/utils/boardCommands'
import { topModal } from '~/utils/overlayHost'

const { t } = useI18n()
const appStore = useAppStore()
const projectStore = useProjectStore()
const appSettings = useAppSettingsStore()
const searchInput = ref(null)

const tooltipsOn = computed(() => appSettings.navbarTooltips !== false)
const navItems = computed(() => {
  if (!isRemote) return appStore.navbar
  return appStore.navbar.filter((name) => name !== 'add' && name !== 'project')
})

/** Tip opens toward the content area, opposite the sidebar edge. */
const tipSide = computed(() => (appSettings.navbarSide === 'right' ? 'left' : 'right'))

function navIconClass(icon) {
  if (icon === 'filter') return ['icon', { active: appStore.filterPanelOpen }]
  return 'icon'
}

/** `aria-expanded` for the filter, the one icon that opens a panel beside the board. */
function navExpanded(icon) {
  return icon === 'filter' ? appStore.filterPanelOpen : undefined
}

function tipLabel(icon) {
  const map = {
    add: 'navbar.import',
    upload: 'navbar.import',
    project: 'navbar.selectProject',
    filter: 'navbar.filter',
    settings: 'navbar.settings',
    about: 'navbar.about',
    folder: 'navbar.importFolders',
  }
  return t(map[icon] || 'navbar.search')
}

async function focusSearchInput() {
  await nextTick()
  // Wait a frame so the slide-in transition has mounted the input.
  requestAnimationFrame(() => {
    searchInput.value?.focus?.()
  })
}

const projectTags = computed(() => projectStore.configFile.tags ?? [])
const searchChips = ref(null)
const canClear = computed(() =>
  !!appStore.Searchbar.SearchbarContent
  || appStore.selectedTagIds.length > 0
  || (projectStore.configFile.settings?.sortMode && projectStore.configFile.settings.sortMode !== 'user'),
)

function syncSearchExtra() {
  if (typeof document === 'undefined') return
  const h = appStore.Searchbar.SearchbarActive && projectTags.value.length
    ? (searchChips.value?.offsetHeight || 0)
    : 0
  document.documentElement.style.setProperty('--search-extra', `${h}px`)
}

watch(
  () => [appStore.Searchbar.SearchbarActive, projectTags.value.length, appStore.selectedTagIds.length],
  async () => {
    await nextTick()
    syncSearchExtra()
  },
)

function clearSearch() {
  appStore.clearBoardFilters()
  focusSearchInput()
}

/** The search shortcut. A dialog in front has the search for itself (the settings do). */
function onSearchCommand() {
  if (topModal()) return
  OpenSearch()
}

function OpenSearch() {
  const next = !appStore.Searchbar.SearchbarActive
  appStore.setSearchOpen(next)
  if (next) focusSearchInput()
}

async function onImportChoice(mode) {
  await nextTick()
  if (mode === 'audio') {
    await pickAudioFilesAndPresent()
  } else if (mode === 'folders') {
    await pickFoldersAndPresent()
  }
}

function IconClicked(icon) {
  if (icon === 'add' || icon === 'upload') {
    appStore.setImportChooserActive(true)
  } else if (icon === 'search') {
    OpenSearch()
  } else if (icon === 'project') {
    appStore.setSelectProjectActive(true)
  } else if (icon === 'filter') {
    appStore.toggleFilterPanel()
  } else if (icon === 'folder') {
    pickFoldersAndPresent()
  } else if (icon === 'settings') {
    appStore.setActiveOverlay(appStore.activeOverlay === 'settings' ? null : 'settings')
  } else if (icon === 'about') {
    appStore.openSettingsTab('about')
  } else if (icon === 'check' || icon === 'multiselect-active' || icon === 'multiselect-inactive') {
    appStore.toggleMultiSelectActive()
  }
}

watch(
  () => appStore.Searchbar.SearchbarActive,
  (active) => {
    if (active) focusSearchInput()
  },
)

onMounted(() => {
  window.addEventListener(BOARD_EVENTS.search, onSearchCommand)
})

onUnmounted(() => {
  window.removeEventListener(BOARD_EVENTS.search, onSearchCommand)
})
</script>
