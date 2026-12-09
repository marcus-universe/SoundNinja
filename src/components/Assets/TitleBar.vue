<template>
  <!-- A modal dialog makes everything outside it inert. The title bar moves
       into the open dialog, so the window can still be dragged, minimised
       and closed; the menu bar stays switched off until the dialog is gone. -->
  <Teleport :to="overlayHost()" :disabled="!modalOpen()">
  <div v-if="showCustomBar" class="titlebar-wrapper" :class="{ 'titlebar-wrapper--tool': !isMainWindow }">
    <!-- Top row: app title + window controls -->
    <div class="titlebar" data-tauri-drag-region>
      <span class="titlebar__title" data-tauri-drag-region>{{ shownTitle }}</span>
      <div class="titlebar__controls">
        <button type="button" class="titlebar__btn titlebar__btn--min" @click="minimize" :aria-label="$t('titlebar.minimize')">
          <svg viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="1" y="5.5" width="10" height="1" rx="0.5" fill="currentColor"/>
          </svg>
        </button>
        <button
          type="button"
          class="titlebar__btn titlebar__btn--max"
          @click="toggleMaximize"
          :aria-label="isMaximized ? $t('titlebar.restore') : $t('titlebar.maximize')"
        >
          <!-- Restore (two overlapping squares) when maximized -->
          <svg v-if="isMaximized" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="3.5" y="1.5" width="7" height="7" rx="0.5" stroke="currentColor" stroke-width="1.2" fill="none"/>
            <rect x="1.5" y="3.5" width="7" height="7" rx="0.5" stroke="currentColor" stroke-width="1.2" fill="var(--color-bg, #222831)"/>
          </svg>
          <!-- Maximize (single square) when windowed -->
          <svg v-else viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="1.5" y="1.5" width="9" height="9" rx="0.5" stroke="currentColor" stroke-width="1.2" fill="none"/>
          </svg>
        </button>
        <button type="button" class="titlebar__btn titlebar__btn--close" @click="closeWindow" :aria-label="$t('titlebar.close')">
          <svg viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
            <line x1="1.5" y1="1.5" x2="10.5" y2="10.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
            <line x1="10.5" y1="1.5" x2="1.5" y2="10.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
    </div>

    <!-- Second row: app menu bar (main window only) -->
    <div
      v-if="showAppMenu"
      class="menubar"
      :class="{ 'menubar--off': modalOpen() }"
      :inert="modalOpen()"
      @mouseenter="cancelCloseMenu"
      @mouseleave="scheduleCloseMenu"
    >
      <div
        v-for="menu in menus"
        :key="menu.id"
        class="menubar__item"
        :class="{ active: openMenu === menu.id }"
        @click="toggleMenu(menu.id)"
        @mouseenter="openMenu && openMenu !== menu.id ? openMenu = menu.id : undefined"
      >
        {{ $t(menu.labelKey) }}
        <div v-if="openMenu === menu.id" class="menubar__dropdown">
          <template v-for="item in menu.items" :key="item.id">
            <div v-if="item.sep" class="menubar__sep" />
            <div
              v-else-if="item.id === 'recent_sub'"
              class="menubar__entry menubar__entry--sub"
              :class="{ 'is-open': recentOpen }"
              @mouseenter="openRecentSub"
              @mouseleave="scheduleCloseRecentSub"
            >
              <span>{{ $t(item.labelKey) }}</span>
              <span class="menubar__arrow">▶</span>
              <div
                class="menubar__subdropdown"
                @mouseenter="openRecentSub"
                @mouseleave="scheduleCloseRecentSub"
              >
                <div
                  v-if="recentProjects.length === 0"
                  class="menubar__entry menubar__entry--disabled"
                >{{ $t('menu.noRecent') }}</div>
                <div
                  v-for="r in recentProjects"
                  :key="r.dbPath"
                  class="menubar__entry"
                  @click.stop="emitEvent('menu_open_recent', r.dbPath); closeMenu()"
                >{{ r.name }}</div>
              </div>
            </div>
            <div
              v-else-if="isActionItem(item)"
              class="menubar__entry"
              @click.stop="emitEvent(item.event); closeMenu()"
            >{{ $t(item.labelKey) }}</div>
          </template>
        </div>
      </div>
    </div>
  </div>
  </Teleport>
</template>

<script setup lang="ts">
import { platform } from '@tauri-apps/plugin-os'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { emit } from '@tauri-apps/api/event'
import { modalOpen, overlayHost } from '~/utils/overlayHost'
import { currentWindowTitle } from '~/utils/projectActivity'

const appSettings = useAppSettingsStore()

const isDesktopChrome = ref(false)
const isMainWindow = ref(true)
const windowTitle = ref('Sound Ninja')
/** The main window is named after its project; a tool window keeps its own title. */
const shownTitle = computed(() => (isMainWindow.value ? currentWindowTitle() : windowTitle.value))
const openMenu = ref<string | null>(null)
const recentOpen = ref(false)
const isMaximized = ref(false)
let menuCloseTimer: ReturnType<typeof setTimeout> | null = null
let recentCloseTimer: ReturnType<typeof setTimeout> | null = null

const showCustomBar = computed(() =>
  isDesktopChrome.value
  && appSettings.titlebarMode === 'styled'
  && !appSettings.hideTitlebar,
)

/** File/Edit/Help only on main — tool windows get title + controls. */
const showAppMenu = computed(() => showCustomBar.value && isMainWindow.value)

// Keep layout offset in sync when the styled bar appears (store also sets this
// via applyWindowChrome; this covers the brief window before settings load).
watch([showCustomBar, showAppMenu], ([visible, withMenu]) => {
  if (typeof document === 'undefined') return
  if (!visible) return
  document.documentElement.style.setProperty('--topbar_height', withMenu ? '5.6rem' : '3rem')
}, { immediate: true })

const recentProjects = computed(() => appSettings.recentProjects ?? [])

// `?: never` on the fields a variant lacks lets the template tell the three
// apart by `item.sep` without casts.
type MenuSeparator = {
  id: string
  sep: true
  labelKey?: never
  event?: never
}

type MenuRecentSub = {
  id: 'recent_sub'
  labelKey: string
  sep?: never
  event?: never
}

type MenuAction = {
  id: string
  labelKey: string
  event: string
  sep?: never
}

type MenuItem = MenuSeparator | MenuRecentSub | MenuAction

type MenuGroup = {
  id: string
  labelKey: string
  items: MenuItem[]
}

const menus: MenuGroup[] = [
  {
    id: 'file',
    labelKey: 'menu.file',
    items: [
      { id: 'new_project',    labelKey: 'menu.newProject',    event: 'menu_new_project' },
      { id: 'open_project',   labelKey: 'menu.openProject',   event: 'menu_open_project' },
      { id: 'recent_sub',     labelKey: 'menu.openRecent' },
      { id: 'select_project', labelKey: 'menu.selectProject', event: 'menu_select_project' },
      { id: 'sep1', sep: true },
      { id: 'save',           labelKey: 'menu.save',          event: 'menu_save' },
      { id: 'save_as',        labelKey: 'menu.saveAs',        event: 'menu_save_as' },
      { id: 'sep2', sep: true },
      { id: 'import_audio',   labelKey: 'menu.importAudio',   event: 'menu_import_audio' },
      { id: 'import_folders', labelKey: 'menu.importFolders', event: 'menu_import_folders' },
      { id: 'export_soundboard', labelKey: 'menu.exportSoundboard', event: 'menu_export_soundboard' },
      { id: 'import_soundboard', labelKey: 'menu.importSoundboard', event: 'menu_import_soundboard' },
      { id: 'sep3', sep: true },
      { id: 'quit',           labelKey: 'menu.quit',          event: 'menu_quit' },
    ],
  },
  {
    id: 'edit',
    labelKey: 'menu.edit',
    items: [
      { id: 'undo',                 labelKey: 'menu.undo',               event: 'menu_undo' },
      { id: 'redo',                 labelKey: 'menu.redo',               event: 'menu_redo' },
      { id: 'sep_undo', sep: true },
      { id: 'open_settings',        labelKey: 'menu.settings',           event: 'menu_open_settings' },
      { id: 'sep4', sep: true },
      { id: 'open_themes_folder',   labelKey: 'menu.openThemesFolder',   event: 'menu_open_themes_folder' },
      { id: 'open_projects_folder', labelKey: 'menu.openProjectsFolder', event: 'menu_open_projects_folder' },
    ],
  },
  {
    id: 'help',
    labelKey: 'menu.help',
    items: [
      { id: 'check_updates', labelKey: 'menu.checkUpdates', event: 'menu_check_updates' },
      { id: 'about', labelKey: 'menu.about', event: 'menu_open_about' },
    ],
  },
]

function isActionItem(item: MenuItem): item is MenuAction {
  return !('sep' in item) && item.id !== 'recent_sub'
}

function toggleMenu(id: string) {
  cancelCloseMenu()
  openMenu.value = openMenu.value === id ? null : id
  if (!openMenu.value) recentOpen.value = false
}

function closeMenu() {
  if (menuCloseTimer) {
    clearTimeout(menuCloseTimer)
    menuCloseTimer = null
  }
  if (recentCloseTimer) {
    clearTimeout(recentCloseTimer)
    recentCloseTimer = null
  }
  openMenu.value = null
  recentOpen.value = false
}

function cancelCloseMenu() {
  if (menuCloseTimer) {
    clearTimeout(menuCloseTimer)
    menuCloseTimer = null
  }
}

function scheduleCloseMenu() {
  cancelCloseMenu()
  menuCloseTimer = setTimeout(() => closeMenu(), 280)
}

function openRecentSub() {
  if (recentCloseTimer) {
    clearTimeout(recentCloseTimer)
    recentCloseTimer = null
  }
  recentOpen.value = true
}

function scheduleCloseRecentSub() {
  if (recentCloseTimer) clearTimeout(recentCloseTimer)
  recentCloseTimer = setTimeout(() => { recentOpen.value = false }, 280)
}

async function emitEvent(event: string, payload?: unknown) {
  if (event === 'menu_quit') {
    const w = getCurrentWindow()
    await w.close()
    return
  }
  await emit(event, payload)
}

const win = getCurrentWindow()
let unlistenResized: (() => void) | null = null

async function refreshMaximized() {
  try {
    isMaximized.value = await win.isMaximized()
  } catch {
    isMaximized.value = false
  }
}

function minimize() { win.minimize() }
async function toggleMaximize() {
  await win.toggleMaximize()
  await refreshMaximized()
}
function closeWindow() { win.close() }

onMounted(async () => {
  try {
    isMainWindow.value = win.label === 'main'
    windowTitle.value = (await win.title()) || (isMainWindow.value ? 'Sound Ninja' : win.label)
  } catch {
    isMainWindow.value = true
    windowTitle.value = 'Sound Ninja'
  }
  try {
    const p = await platform()
    isDesktopChrome.value = p === 'windows' || p === 'linux'
  } catch {
    isDesktopChrome.value = false
  }
  await refreshMaximized()
  try {
    unlistenResized = await win.onResized(() => { refreshMaximized() })
  } catch { /* non-tauri */ }
})

onUnmounted(() => {
  if (unlistenResized) unlistenResized()
  if (menuCloseTimer) clearTimeout(menuCloseTimer)
  if (recentCloseTimer) clearTimeout(recentCloseTimer)
})
</script>
