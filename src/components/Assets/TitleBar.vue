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
        <button type="button" class="titlebar__btn titlebar__btn--min" :aria-label="$t('titlebar.minimize')" @click="minimize">
          <svg viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="1" y="5.5" width="10" height="1" rx="0.5" fill="currentColor"/>
          </svg>
        </button>
        <button
          type="button"
          class="titlebar__btn titlebar__btn--max"
          :aria-label="isMaximized ? $t('titlebar.restore') : $t('titlebar.maximize')"
          @click="toggleMaximize"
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
        <button type="button" class="titlebar__btn titlebar__btn--close" :aria-label="$t('titlebar.close')" @click="closeWindow">
          <svg viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
            <line x1="1.5" y1="1.5" x2="10.5" y2="10.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
            <line x1="10.5" y1="1.5" x2="1.5" y2="10.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
    </div>

    <!-- Second row: app menu bar (main window only). One tab stop; the
         arrow keys move inside it, F10 jumps to it and back. -->
    <div
      v-if="showAppMenu"
      ref="menubarEl"
      class="menubar"
      :class="{ 'menubar--off': modalOpen() }"
      :inert="modalOpen()"
      role="menubar"
      data-nav-region="menubar"
      :aria-label="$t('titlebar.menuBar')"
      @focusin="onBarFocusIn"
    >
      <div v-for="(menu, index) in menus" :key="menu.id" class="menubar__group" role="none">
        <button
          :id="`${uid}-${menu.id}`"
          type="button"
          class="menubar__item"
          :class="{ active: openMenu === menu.id }"
          role="menuitem"
          aria-haspopup="menu"
          :aria-expanded="openMenu === menu.id"
          :tabindex="index === barIndex ? 0 : -1"
          @click="onBarClick(index, $event)"
          @mouseenter="onBarHover(index)"
          @keydown="onBarKey(index, $event)"
        >{{ $t(menu.labelKey) }}</button>
        <div
          v-if="openMenu === menu.id"
          class="menubar__dropdown"
          role="menu"
          :aria-labelledby="`${uid}-${menu.id}`"
          tabindex="-1"
          data-menu-level
          @keydown="onDropdownKey"
          @pointermove="onMenuPointerMove"
        >
          <template v-for="item in menu.items" :key="item.id">
            <div v-if="item.sep" class="menubar__sep" role="separator" />
            <div
              v-else-if="item.id === 'recent_sub'"
              class="menubar__sub"
              role="none"
              @mouseenter="openRecentSub"
              @mouseleave="scheduleCloseRecentSub"
            >
              <button
                type="button"
                class="menubar__entry"
                :class="{ 'is-open': recentOpen }"
                role="menuitem"
                aria-haspopup="menu"
                :aria-expanded="recentOpen"
                tabindex="-1"
                @click.stop="onRecentRowClick"
              >
                <span>{{ $t(item.labelKey) }}</span>
                <span class="menubar__arrow" aria-hidden="true">▶</span>
              </button>
              <div
                v-if="recentOpen"
                class="menubar__subdropdown"
                role="menu"
                :aria-label="$t(item.labelKey)"
                tabindex="-1"
                data-menu-level
                @keydown="onRecentKey"
                @pointermove="onMenuPointerMove"
              >
                <button
                  v-if="recentProjects.length === 0"
                  type="button"
                  class="menubar__entry menubar__entry--disabled"
                  role="menuitem"
                  disabled
                >{{ $t('menu.noRecent') }}</button>
                <button
                  v-for="r in recentProjects"
                  :key="r.dbPath"
                  type="button"
                  class="menubar__entry"
                  role="menuitem"
                  tabindex="-1"
                  @click.stop="runEntry('menu_open_recent', r.dbPath)"
                >{{ r.name }}</button>
              </div>
            </div>
            <button
              v-else-if="isActionItem(item)"
              type="button"
              class="menubar__entry"
              role="menuitem"
              tabindex="-1"
              @click.stop="runEntry(item.event)"
            >{{ $t(item.labelKey) }}</button>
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
import { onMenuKeydown, onMenuPointerMove, step, stopsOf, type MenuLevel } from '~/utils/menuNav'
import { keyboardUsedLast } from '~/utils/keyTarget'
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
let recentCloseTimer: ReturnType<typeof setTimeout> | null = null

const menubarEl = ref<HTMLElement | null>(null)
/** Which of File, Edit, Help is the bar's one tab stop: the one used last. */
const barIndex = ref(0)
/** What had the focus before it went into the bar. It gets the focus back. */
let barOrigin: HTMLElement | null = null
/**
 * The bar was entered with the mouse. Then a menu that closes without a
 * choice gives the focus back too: a File button that kept it would hold on
 * to every key, and the app's shortcuts would seem dead.
 */
let viaPointer = false
const uid = useId()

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

const projectStore = useProjectStore()

const menus = computed<MenuGroup[]>(() => [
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
      { id: 'find_duplicates', labelKey: 'menu.findDuplicates', event: 'menu_find_duplicates' },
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
      // Only while there is a project whose folder it could be.
      ...(projectStore.currentProjectPath
        ? [{ id: 'open_project_folder', labelKey: 'menu.openProjectFolder', event: 'menu_open_project_folder' }]
        : []),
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
])

function isActionItem(item: MenuItem): item is MenuAction {
  return !('sep' in item) && item.id !== 'recent_sub'
}

function barButtons(): HTMLElement[] {
  return [...(menubarEl.value?.querySelectorAll<HTMLElement>('.menubar__item') ?? [])]
}

/** True when the focus is inside the part of the bar `selector` names. */
function focusIn(selector: string): boolean {
  const active = document.activeElement
  return !!active && !!menubarEl.value?.querySelector(selector)?.contains(active)
}

// A list that goes away with the focus in it hands the focus to the entry
// it hung from, before it is removed: a focus that fell to the page would
// leave the menu open with no key reaching it.
function closeRecentSub() {
  if (recentCloseTimer) {
    clearTimeout(recentCloseTimer)
    recentCloseTimer = null
  }
  if (focusIn('.menubar__subdropdown')) {
    menubarEl.value?.querySelector<HTMLElement>('.menubar__sub > .menubar__entry')?.focus({ preventScroll: true })
  }
  recentOpen.value = false
}

function closeMenu() {
  closeRecentSub()
  if (focusIn('.menubar__dropdown')) barButtons()[barIndex.value]?.focus({ preventScroll: true })
  openMenu.value = null
}

/** Closes the menus without a choice; see `viaPointer`. */
function dismiss() {
  if (viaPointer) leaveBar()
  else closeMenu()
}

/** Puts the focus on the first (or last) entry of the level, or on the level when it has none. */
function focusLevel(selector: string, last = false) {
  const level = menubarEl.value?.querySelector<HTMLElement>(selector)
  if (!level) return
  const stops = stopsOf(level)
  const entry = (last ? stops.at(-1) : stops[0]) ?? level
  entry.focus({ preventScroll: true })
}

/**
 * Opens one of the bar's menus. The focus goes to its button first, while the
 * menu that was open is still on the page: a focus that fell out of a removed
 * menu would look like the user had left the bar.
 */
function openMenuAt(index: number, focus: 'button' | 'first' | 'last') {
  const at = (index + menus.value.length) % menus.value.length
  closeRecentSub()
  openMenu.value = menus.value[at]?.id ?? null
  barIndex.value = at
  barButtons()[at]?.focus({ preventScroll: true })
  if (focus !== 'button') nextTick(() => focusLevel('.menubar__dropdown', focus === 'last'))
}

/** Closes the menus and gives the focus back to where it was before the bar. */
function leaveBar() {
  closeMenu()
  const back = barOrigin
  barOrigin = null
  viaPointer = false
  if (back?.isConnected) back.focus({ preventScroll: true })
  // Not every element takes the focus back; then it leaves the bar anyway.
  const active = document.activeElement
  if (active instanceof HTMLElement && menubarEl.value?.contains(active)) active.blur()
}

function onBarFocusIn(e: FocusEvent) {
  const bar = menubarEl.value
  const from = e.relatedTarget
  if (!bar || (from instanceof Node && bar.contains(from))) return
  barOrigin = from instanceof HTMLElement ? from : null
  viaPointer = !keyboardUsedLast()
}

function onBarClick(index: number, e: MouseEvent) {
  if (openMenu.value === menus.value[index]?.id) {
    dismiss()
    return
  }
  // A click without a pointer is Enter or Space: the keyboard goes into the menu.
  openMenuAt(index, e.detail === 0 ? 'first' : 'button')
}

/** With a menu open, the mouse opens whichever one it is over. */
function onBarHover(index: number) {
  if (openMenu.value && openMenu.value !== menus.value[index]?.id) openMenuAt(index, 'button')
}

function onBarKey(index: number, e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  const open = openMenu.value !== null
  const move = (to: number) => {
    if (open) openMenuAt(to, 'button')
    else barButtons()[to]?.focus()
    barIndex.value = to
  }
  switch (e.key) {
    case 'ArrowRight':
    case 'ArrowLeft':
      move(step(menus.value.length, index, e.key === 'ArrowRight' ? 1 : -1))
      break
    case 'Home':
      move(0)
      break
    case 'End':
      move(menus.value.length - 1)
      break
    case 'ArrowDown':
      openMenuAt(index, 'first')
      break
    case 'ArrowUp':
      openMenuAt(index, 'last')
      break
    case 'Escape':
      if (open) dismiss()
      else leaveBar()
      break
    case 'Tab':
      // Goes on to the next control; an open menu does not stay behind.
      closeMenu()
      viaPointer = false
      return
    default:
      return
  }
  e.preventDefault()
  e.stopPropagation()
}

/** Tab from inside a menu: the focus goes to its button and on from there. */
function leaveFromMenu() {
  barButtons()[barIndex.value]?.focus({ preventScroll: true })
  closeMenu()
  viaPointer = false
}

const dropdownKeys: MenuLevel = {
  back: () => {
    barButtons()[barIndex.value]?.focus()
    closeMenu()
  },
  leave: leaveFromMenu,
  across: (delta) => openMenuAt(barIndex.value + delta, 'first'),
  beforeMove: closeRecentSub,
}

const recentKeys: MenuLevel = {
  back: () => {
    menubarEl.value?.querySelector<HTMLElement>('.menubar__sub > .menubar__entry')?.focus()
    closeRecentSub()
  },
  submenu: true,
  leave: leaveFromMenu,
  across: (delta) => openMenuAt(barIndex.value + delta, 'first'),
}

function onDropdownKey(e: KeyboardEvent) {
  onMenuKeydown(e, dropdownKeys)
}

function onRecentKey(e: KeyboardEvent) {
  onMenuKeydown(e, recentKeys)
}

function openRecentSub() {
  if (recentCloseTimer) {
    clearTimeout(recentCloseTimer)
    recentCloseTimer = null
  }
  recentOpen.value = true
}

// The mouse gets a moment to cross the other entries on its way into the list.
function scheduleCloseRecentSub() {
  if (recentCloseTimer) clearTimeout(recentCloseTimer)
  recentCloseTimer = setTimeout(closeRecentSub, 280)
}

function onRecentRowClick(e: MouseEvent) {
  openRecentSub()
  if (e.detail === 0) nextTick(() => focusLevel('.menubar__subdropdown'))
}

function runEntry(event: string, payload?: unknown) {
  leaveBar()
  void emitEvent(event, payload)
}

/** F10 jumps into the menu bar, and out of it again. Shift+F10 is the context menu's. */
function onWindowKey(e: KeyboardEvent) {
  if (e.key !== 'F10' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return
  // A shortcut bound to F10 has taken the key already.
  if (e.defaultPrevented || !showAppMenu.value || modalOpen()) return
  const bar = menubarEl.value
  if (!bar) return
  // Not out of an open context menu, which would stay open behind the bar.
  const active = document.activeElement
  if (active?.closest('[data-menu-level]') && !bar.contains(active)) return
  e.preventDefault()
  if (bar.contains(active)) leaveBar()
  else barButtons()[barIndex.value]?.focus()
}

// A menu stays open until something is chosen, Escape is pressed, or the
// user turns to something else: a press outside the bar, or another window.
function onOutsidePointer(e: PointerEvent) {
  if (openMenu.value && e.target instanceof Node && !menubarEl.value?.contains(e.target)) dismiss()
}

function onWindowBlur() {
  if (openMenu.value) dismiss()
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
  window.addEventListener('keydown', onWindowKey)
  window.addEventListener('pointerdown', onOutsidePointer, true)
  window.addEventListener('blur', onWindowBlur)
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
  window.removeEventListener('keydown', onWindowKey)
  window.removeEventListener('pointerdown', onOutsidePointer, true)
  window.removeEventListener('blur', onWindowBlur)
  if (unlistenResized) unlistenResized()
  if (recentCloseTimer) clearTimeout(recentCloseTimer)
})
</script>
