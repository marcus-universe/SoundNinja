<template>
  <Transition name="overlay-fade">
    <ModalBase
      v-if="appStore.activeOverlay === 'settings'"
      class="settings-overlay"
      :label="$t('settings.title')"
      @close="appStore.setActiveOverlay(null)"
    >
      <div class="settings-panel" :class="{ 'is-detail': phoneDetail }">

        <header v-if="phone" class="settings-phone-head">
          <button
            v-if="phoneDetail"
            type="button"
            class="settings-phone-head__back"
            :aria-label="$t('remoteUi.settingsBack')"
            @click="detail = false; query = ''"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
          <span v-else class="settings-phone-head__side" />
          <h2 class="settings-phone-head__title">{{ phoneDetail ? (searching ? $t('settings.search') : activeTabLabel) : $t('settings.title') }}</h2>
          <button
            type="button"
            class="settings-phone-head__close"
            :aria-label="$t('settings.close')"
            @click="appStore.setActiveOverlay(null)"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </header>
        <DialogCloseButton v-if="!phone" :title="$t('settings.close')" @close="appStore.setActiveOverlay(null)" />

        <!-- Sidebar -->
        <aside :class="['settings-sidebar', { 'settings-sidebar--collapsed': sidebarCollapsed && !phone }]">
          <button
            v-if="!phone"
            type="button"
            class="settings-collapse-btn"
            :title="sidebarCollapsed ? $t('settings.expand') : $t('settings.collapse')"
            @click="sidebarCollapsed = !sidebarCollapsed"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="3" y1="6" x2="21" y2="6"/>
              <line x1="3" y1="12" x2="21" y2="12"/>
              <line x1="3" y1="18" x2="21" y2="18"/>
            </svg>
          </button>

          <div v-if="!phone" class="settings-sidebar__header">
            <span class="settings-sidebar__header-text">{{ $t('settings.title') }}</span>
          </div>

          <search v-show="phone || !sidebarCollapsed" class="settings-search">
            <input
              ref="searchEl"
              v-model="query"
              type="search"
              class="settings-input settings-search__input"
              autocomplete="off"
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
              enterkeyhint="search"
              :aria-label="$t('settings.search')"
              :placeholder="$t('settings.search')"
              @keydown.esc="onSearchEscape"
            >
          </search>

          <nav class="settings-nav">
            <button
              v-for="tab in tabs"
              :key="tab.id"
              type="button"
              :class="['settings-nav__item', { active: !phone && !searching && activeTab === tab.id }]"
              :aria-current="!phone && !searching && activeTab === tab.id ? 'page' : undefined"
              :title="tab.label"
              @click="selectTab(tab.id)"
            >
              <!-- eslint-disable-next-line vue/no-v-html -- fixed icons from this file -->
              <span class="settings-nav__icon" aria-hidden="true" v-html="tab.icon" />
              <span class="settings-nav__label">{{ tab.label }}</span>
              <svg v-if="phone" class="settings-nav__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          </nav>
        </aside>

        <!-- Tab content -->
        <main ref="contentEl" class="settings-content" tabindex="-1">
          <template v-if="searching">
            <SettingsSection ref="resultsEl">
              <SettingsSection><SettingsGeneral /></SettingsSection>
              <SettingsSection><SettingsAppearance /></SettingsSection>
              <SettingsSection><SettingsControls /></SettingsSection>
              <SettingsSection><SettingsPerformance /></SettingsSection>
              <SettingsSection v-if="!isRemote"><SettingsRemote /></SettingsSection>
            </SettingsSection>
            <section v-if="elsewhere.length" class="settings-search__elsewhere">
              <button
                v-for="place in elsewhere"
                :key="place.id"
                type="button"
                class="settings-btn"
                @click="selectTab(place.tab, place.sub)"
              >
                {{ $t('settings.searchElsewhere', { name: place.label }) }}
              </button>
            </section>
            <p v-if="!resultsVisible && !elsewhere.length" class="settings-search__empty" role="status">
              {{ $t('settings.searchEmpty', { name: query.trim() }) }}
            </p>
          </template>
          <SettingsGeneral v-else-if="activeTab === 'general'" />
          <SettingsAppearance v-else-if="activeTab === 'appearance'" />
          <SettingsAudio v-else-if="activeTab === 'audio'" />
          <SettingsControls v-else-if="activeTab === 'controls'" />
          <SettingsPerformance v-else-if="activeTab === 'performance'" />
          <SettingsRemote v-else-if="activeTab === 'remote'" />
          <SettingsAbout v-else-if="activeTab === 'about'" />
        </main>

      </div>
    </ModalBase>
  </Transition>

  <SelectProjectDialog />
</template>

<script setup lang="ts">
import { BOARD_EVENTS } from '~/utils/boardCommands'
import { isRemote } from '~/utils/runtime'
import { matchesWords, queryWords } from '~/utils/settingsSearch'
import { subtabsOf, tabOfSubtab } from '~/utils/settingsTabs'

const { t } = useI18n()
const appStore = useAppStore()

const contentEl = ref<HTMLElement | null>(null)
const activeTab = ref('general')

// ── Search ─────────────────────────────────────────────────────────────────
// The tabs built from SettingRow are searched row by row: all of them are
// shown, each row only when it matches. The parts that are not (audio, the
// hotkey lists, about) offer a jump there when their names match.
const query = ref('')
const searchEl = ref<HTMLInputElement | null>(null)
const resultsEl = ref<{ visible: boolean } | null>(null)
provideSettingsSearch(query)
const searching = computed(() => queryWords(query.value).length > 0)
const resultsVisible = computed(() => resultsEl.value?.visible ?? false)

const ELSEWHERE: { tab: string; sub?: string; label?: string; terms: string[] }[] = [
  { tab: 'audio', terms: ['settings.audio.audioDriver', 'settings.audio.outputDevice', 'settings.audio.inputDevice', 'settings.audio.outputVolume', 'settings.audio.inputVolume', 'settings.audio.asioOutputMatrix', 'settings.audio.asioInputMatrix'] },
  { tab: 'controls', sub: 'hotkeys', label: 'settings.hotkeys.actions', terms: ['settings.hotkeys.actionsHint', 'settings.hotkeys.pressKey'] },
  { tab: 'controls', sub: 'soundHotkeys', label: 'settings.hotkeys.triggers', terms: ['settings.hotkeys.globalTriggers', 'settings.hotkeys.addTrigger'] },
  { tab: 'controls', sub: 'midi', label: 'settings.midi.title', terms: ['settings.midi.device', 'settings.midi.actions', 'settings.midi.sounds'] },
  { tab: 'about', terms: ['settings.about.releaseNotes', 'settings.about.licenseLink', 'settings.about.githubLink'] },
]
const elsewhere = computed(() => {
  const words = queryWords(query.value)
  if (!words.length) return []
  return ELSEWHERE.flatMap((place) => {
    const tab = tabs.value.find((x) => x.id === place.tab)
    if (!tab || (place.sub && !subtabsOf(place.tab, isRemote).some((s) => s.id === place.sub))) return []
    const label = place.label ? t(place.label) : tab.label
    // "Hotkeys" finds both hotkey lists even where their names do not say it.
    const names = [label, ...place.terms.map((key) => t(key)), ...(place.sub ? [t('settings.hotkeys.title'), tab.label] : [])]
    if (!matchesWords(words, names)) return []
    return [{ id: place.sub ?? place.tab, tab: place.tab, sub: place.sub, label }]
  })
})

// ── Sub-tabs ───────────────────────────────────────────────────────────────
// Each tab remembers its sub-tab while the settings stay open.
const subByTab = reactive<Record<string, string>>({})
provideSettingsSubtabs({
  current: (tab) => {
    const subs = subtabsOf(tab, isRemote)
    const picked = subByTab[tab]
    return subs.some((s) => s.id === picked) ? picked : subs[0]?.id
  },
  select: (tab, sub) => { subByTab[tab] = sub },
  searching,
})

// The search shortcut (Ctrl+F unless changed) searches the settings while they are open.
function onSearchCommand() {
  if (appStore.activeOverlay !== 'settings') return
  searchEl.value?.focus()
  searchEl.value?.select()
}

/** Escape first empties the field; only an empty field lets it close the settings. */
function onSearchEscape(e: KeyboardEvent) {
  if (!query.value) return
  e.preventDefault()
  e.stopPropagation()
  query.value = ''
}

watch(searching, (on) => {
  if (on && narrow.value) detail.value = true
})

function focusContent() {
  nextTick(() => {
    if (appStore.activeOverlay !== 'settings') return
    contentEl.value?.focus({ preventScroll: true })
  })
}
const sidebarCollapsed = ref(false)
const narrow = ref(false)
const detail = ref(false)
const phone = computed(() => isRemote && narrow.value)
const phoneDetail = computed(() => phone.value && (detail.value || searching.value))
const activeTabLabel = computed(() => tabs.value.find((tab) => tab.id === activeTab.value)?.label || '')
let mq: MediaQueryList | null = null

function onMq() {
  narrow.value = !!mq?.matches
  if (!narrow.value) detail.value = false
}

function selectTab(id: string, sub?: string) {
  activeTab.value = id
  if (sub) subByTab[id] = sub
  query.value = ''
  if (isRemote && narrow.value) detail.value = true
  focusContent()
}

onMounted(() => {
  window.addEventListener(BOARD_EVENTS.search, onSearchCommand)
  mq = window.matchMedia('(max-width: 639px)')
  onMq()
  mq.addEventListener('change', onMq)
})
onUnmounted(() => {
  window.removeEventListener(BOARD_EVENTS.search, onSearchCommand)
  mq?.removeEventListener('change', onMq)
})

const tabs = computed(() => {
  const all = [
  {
    id: 'general',
    label: t('settings.tabs.general'),
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z"/></svg>`,
  },
  {
    id: 'appearance',
    label: t('settings.tabs.appearance'),
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22a10 10 0 110-20c5.5 0 10 4 10 9a5 5 0 01-5 5h-1.8a1.7 1.7 0 00-1.2 2.9A1.7 1.7 0 0112 22z"/><circle cx="7.5" cy="10.5" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16.5" cy="10.5" r="1"/></svg>`,
  },
  {
    id: 'audio',
    label: t('settings.tabs.audio'),
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 010 14.14M15.54 8.46a5 5 0 010 7.07"/></svg>`,
  },
  {
    id: 'controls',
    label: t('settings.tabs.controls'),
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M6 16h12"/></svg>`,
  },
  {
    id: 'performance',
    label: t('settings.tabs.performance'),
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>`,
  },
  {
    id: 'remote',
    label: t('settings.tabs.remote'),
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 010 8.49M7.76 16.24a6 6 0 010-8.49M19.07 4.93a10 10 0 010 14.14M4.93 19.07a10 10 0 010-14.14"/></svg>`,
  },
  {
    id: 'about',
    label: t('settings.tabs.about'),
    icon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
  },
  ]
  return isRemote ? all.filter((tab) => tab.id !== 'remote') : all
})

watch(() => appStore.activeOverlay, (val) => {
  if (val !== 'settings') {
    detail.value = false
    return
  }
  // A tab, or a sub-tab, which opens its tab on it.
  const pending = appStore.consumePendingSettingsTab()
  const pendingTab = pending ? (tabOfSubtab(pending) ?? pending) : null
  if (pending && pendingTab && tabs.value.some((tab) => tab.id === pendingTab)) {
    activeTab.value = pendingTab
    if (pendingTab !== pending) subByTab[pendingTab] = pending
    if (narrow.value) detail.value = true
  } else if (narrow.value) {
    detail.value = false
  }
  focusContent()
}, { immediate: true })
</script>
