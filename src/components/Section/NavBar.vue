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
          <!-- The board stays filtered with the search closed: say so. -->
          <span
            v-if="appStore.boardFiltered && !appStore.Searchbar.SearchbarActive"
            class="nav-btn__dot"
            aria-hidden="true"
          />
        </button>
      </QuickInfo>

      <transition name="slideIn">
        <SearchBar v-if="appStore.Searchbar.SearchbarActive" />
      </transition>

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
            :aria-label="tipLabel(navelm)"
            aria-haspopup="dialog"
            @click="IconClicked(navelm)"
          >
            <Icons :icon="navelm" custom-class="icon" />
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
          data-keeps-selection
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
const appSettings = useAppSettingsStore()

const tooltipsOn = computed(() => appSettings.navbarTooltips !== false)
const navItems = computed(() => {
  if (!isRemote) return appStore.navbar
  return appStore.navbar.filter((name) => name !== 'add' && name !== 'project')
})

/** Tip opens toward the content area, opposite the sidebar edge. */
const tipSide = computed(() => (appSettings.navbarSide === 'right' ? 'left' : 'right'))

function tipLabel(icon) {
  const map = {
    add: 'navbar.import',
    upload: 'navbar.import',
    project: 'navbar.selectProject',
    settings: 'navbar.settings',
    about: 'navbar.about',
    folder: 'navbar.importFolders',
  }
  return t(map[icon] || 'navbar.search')
}

/** The search shortcut. A dialog in front has the search for itself (the settings do). */
function onSearchCommand() {
  if (topModal()) return
  OpenSearch()
}

function OpenSearch() {
  appStore.setSearchOpen(!appStore.Searchbar.SearchbarActive)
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

onMounted(() => {
  window.addEventListener(BOARD_EVENTS.search, onSearchCommand)
})

onUnmounted(() => {
  window.removeEventListener(BOARD_EVENTS.search, onSearchCommand)
})
</script>
