<template>
    <div
        class="SoundContainer"
        :class="{
          'SoundContainer--player-large': showPlayer && playerLarge,
          'SoundContainer--bulk': appStore.multiSelectActive,
          'SoundContainer--reorder': canReorder,
        }"
        :style="bulkBarHeight ? { '--bulk-bar-height': bulkBarHeight + 'px' } : {}"
    >
        <div
            ref="scrollRef"
            class="SoundContainer__scroll"
            :class="{ 'SoundContainer__scroll--selecting': !!marqueeRect }"
            data-nav-region="board"
            data-nav-wrap
            @contextmenu.prevent="openBoardMenu"
            @pointerdown="onBoardPointerDown"
            @pointerdown.capture="freeLayout.onPointerDown"
        >
        <div
            ref="shieldRef"
            class="scroll-shield"
            aria-hidden="true"
            @pointermove="onShieldPointer"
            @pointerdown="onShieldPointer"
        />
        <Transition
            :name="tabTransitionName"
            :mode="tabTransitionMode"
            :css="tabTransition !== 'none'"
            :duration="tabTransitionDuration"
        >
        <div :key="'tab:' + currentTab" class="SoundTab-wrap">
        <div
            ref="boardRef"
            class="SoundTab flex_c_v flex_start"
            :class="{ 'SoundTab--fit': Settings?.fitButtonWidth, 'SoundTab--free': freeLayoutOn }"
            :style="uniformHeight ? { '--btn-min-height': uniformHeight + 'px' } : {}"
        >
            <!-- Orphan strip: sounds before first group -->
            <div
                ref="orphansRef"
                class="sound-orphans sound-section-body flex_c_h flex_start button-gaps flex_wrap"
                :class="[orphanAlignClass, { 'sound-orphans--empty': orphanSounds.length === 0 }]"
                data-section-id="orphans"
                data-nav-section
            >
                <SoundButton
                    v-for="sound in orphanSounds"
                    :key="'s:' + sound.path"
                    :class="{ 'sound-drag-away': dragAwayPaths.has(sound.path), 'sound-free-origin': freeLayout.dragging.has(sound.path) }"
                    :sound="sound"
                    :btn-style="getBtnStyle(sound)"
                    :multi-select="appStore.multiSelectActive"
                    :gif-animate="gifAnimateAlways"
                    :gif-animate-on-hover="gifAnimateOnHover"
                    :gif-pos-x="sound.gifPosX ?? 50"
                    :gif-pos-y="sound.gifPosY ?? 50"
                    :has-gif="!!sound.gifId"
                    :data-sound-path="sound.path"
                    :moving="appStore.movingSoundPath === sound.path"
                    @move-key="(e) => onMoveKey(sound, e)"
                    @play="(e) => onSoundClick(sound, e)"
                    @contextmenu="(e) => { e.stopPropagation(); openSoundMenu(e, sound) }"
                />
            </div>

            <!-- Group cards -->
            <div
              v-if="groupedLayout"
              ref="groupsOuterRef"
              class="sound-groups-outer"
            >
                <!-- A group without hits is hidden, not left out: the layout is read from these elements. -->
                <div
                    v-for="sec in groupSections"
                    v-show="!appStore.boardFiltered || sec.sounds.length > 0"
                    :key="'g:' + sec.sep.id"
                    class="sound-group tab-separator"
                    :class="{
                      'sound-group--folded': !isOpen(sec.sep),
                      'sound-group--empty': sec.sounds.length === 0,
                      'sound-group--drop': dropGroupId === sec.sep.id,
                      'sound-group--resizing': groupLayout.resizing.value === sec.sep.id,
                      'sound-group--resizing-height': freeLayout.resizing.value === sec.sep.id,
                    }"
                    :data-sep-id="sec.sep.id"
                    :style="groupCardStyle(sec.sep)"
                    data-nav-section
                    @contextmenu.prevent.stop="(e) => openSeparatorMenu(e, sec.sep)"
                >
                    <GroupHeader
                        :name="groupName(sec.sep)"
                        :name-color="sec.sep.nameColor"
                        :sounds="sec.sounds"
                        :open="isOpen(sec.sep)"
                        :controls="'group-' + sec.sep.id"
                        @toggle="onGroupToggle(sec.sep)"
                    />
                    <div class="sound-group__fold">
                    <div :id="'group-' + sec.sep.id" class="sound-group__clip" :inert="!isOpen(sec.sep)">
                    <div
                        class="sound-group__body sound-section-body flex_c_h flex_start button-gaps flex_wrap"
                        :class="alignClassFor(sec.sep)"
                        :data-section-id="sec.sep.id"
                    >
                        <SoundButton
                            v-for="sound in sec.sounds"
                            :key="'s:' + sound.path"
                            :class="{ 'sound-drag-away': dragAwayPaths.has(sound.path), 'sound-free-origin': freeLayout.dragging.has(sound.path) }"
                            :sound="sound"
                            :btn-style="getBtnStyle(sound)"
                            :multi-select="appStore.multiSelectActive"
                            :gif-animate="gifAnimateAlways"
                            :gif-animate-on-hover="gifAnimateOnHover"
                            :gif-pos-x="sound.gifPosX ?? 50"
                            :gif-pos-y="sound.gifPosY ?? 50"
                            :has-gif="!!sound.gifId"
                            :data-sound-path="sound.path"
                            :moving="appStore.movingSoundPath === sound.path"
                            @move-key="(e) => onMoveKey(sound, e)"
                            @play="(e) => onSoundClick(sound, e)"
                            @contextmenu="(e) => { e.stopPropagation(); openSoundMenu(e, sound) }"
                        />
                    </div>
                    </div>
                    </div>
                    <div
                        v-if="canReorder && groupLayout.roomForColumns.value"
                        class="sound-group__resize"
                        role="separator"
                        aria-orientation="vertical"
                        :aria-label="$t('boardGroup.resize', { name: groupName(sec.sep) })"
                        :title="$t('boardGroup.resizeHint')"
                        :aria-valuenow="groupLayout.spans.value[sec.sep.id] ?? 12"
                        aria-valuemin="3"
                        aria-valuemax="12"
                        tabindex="-1"
                        data-nav-skip
                        @pointerdown="(e) => groupLayout.startResize(sec.sep.id, e)"
                        @keydown="(e) => groupLayout.onResizeKey(sec.sep.id, e)"
                        @dblclick="groupLayout.resetWidth(sec.sep.id)"
                    />
                    <div
                        v-if="canReorder && freeLayoutOn && isOpen(sec.sep)"
                        class="sound-group__resize sound-group__resize--height"
                        role="separator"
                        aria-orientation="horizontal"
                        :aria-label="$t('boardGroup.resizeHeight', { name: groupName(sec.sep) })"
                        :title="$t('boardGroup.resizeHeightHint')"
                        :aria-valuenow="Math.round(sec.sep.height ?? 0)"
                        aria-valuemin="0"
                        aria-valuemax="500"
                        :aria-valuetext="sec.sep.height ? undefined : $t('contextMenu.widthAuto')"
                        tabindex="-1"
                        data-nav-skip
                        @pointerdown="(e) => freeLayout.startResize(sec.sep.id, e)"
                        @keydown="(e) => freeLayout.onResizeKey(sec.sep.id, e)"
                        @dblclick="freeLayout.resetHeight(sec.sep.id)"
                    />
                </div>
            </div>
        </div>
        </div>
        </Transition>
        <div v-if="nothingFound" class="board-empty" role="status">
            <p class="board-empty__text">
                {{ matchesElsewhere ? $t('filter.noneOnTab') : $t('filter.none') }}
            </p>
            <UIButton v-if="matchesElsewhere" @click="appStore.setCurrentTab('All')">
                {{ $t('filter.showInAll', { count: matchesElsewhere }) }}
            </UIButton>
            <UIButton v-else @click="appStore.clearBoardFilters()">{{ $t('filter.reset') }}</UIButton>
        </div>
        </div>

        <!-- Says what moving a sound with the keyboard does, and how it ended. -->
        <span class="visually-hidden" role="status">{{ moveAnnouncement }}</span>
        <p v-if="appStore.movingSoundPath" class="move-hint" aria-hidden="true">{{ moveHint }}</p>

        <div
            v-if="marqueeRect"
            class="select-marquee"
            :style="{
              left: marqueeRect.left + 'px',
              top: marqueeRect.top + 'px',
              width: marqueeRect.width + 'px',
              height: marqueeRect.height + 'px',
            }"
        />

        <Transition name="fade">
            <div
                v-if="appStore.multiSelectActive"
                ref="bulkBarRef"
                class="bulk-bar"
                :class="{ 'bulk-bar--color-open': bulkColorOpen }"
            >
                <div class="bulk-bar__tools">
                    <span class="bulk-bar__count">{{ $t('bulk.selected', { count: appStore.selectedSoundPaths.length }) }}</span>
                    <div class="bulk-bar__color">
                        <ColorGroupPicker
                            v-model:open="bulkColorOpen"
                            :model-value="bulkOverride"
                            :base-colors="bulkBaseColors"
                            :title="$t('bulk.color')"
                            layout="row"
                            @preview="onBulkPreview"
                            @change="onBulkOverride"
                        />
                    </div>
                    <UISelect
                        select-class="bulk-bar__select"
                        :model-value="bulkTab"
                        :aria-label="$t('bulk.moveToTab')"
                        :options="bulkTabOptions"
                        @update:model-value="pickBulkTab"
                    />
                    <UISelect
                        v-if="groupedLayout"
                        select-class="bulk-bar__select"
                        model-value=""
                        :aria-label="$t('bulk.moveToGroup')"
                        :options="bulkGroupOptions"
                        @update:model-value="pickBulkGroup"
                    />
                    <button type="button" class="bulk-bar__btn bulk-bar__btn--danger" :disabled="appStore.selectedSoundPaths.length === 0" @click="applyBulkDelete">
                        {{ $t('bulk.delete') }}
                    </button>
                    <button type="button" class="bulk-bar__btn bulk-bar__btn--primary" @click="appStore.setMultiSelectActive(false)">{{ $t('bulk.done') }}</button>
                </div>
                <div class="bulk-bar__palette" data-bulk-palette />
            </div>
        </Transition>

        <PlayerBar v-if="showPlayer" />
    </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, provide, reactive, ref, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import Sortable from 'sortablejs'
import { isRemote } from '~/utils/runtime'
import { parseOverride, serializeOverride, resolveEffectiveColors, paintOverride } from '~/utils/colorOverride'
import { normalizeTabTransition } from '~/utils/db'
import { BOARD_GIF_KEY, ensureGifUrls, peekGifUrls } from '~/utils/gifCache'
import { BOARD_STATE_KEY } from '~/utils/boardState'
import { BOARD_EVENTS } from '~/utils/boardCommands'
import { DRAG_TOLERANCE_PX, createPressTracker } from '~/utils/dragClick'
import { reconcileProgress, startProgress as newProgress } from '~/utils/soundProgress'
import { moveInLayout, newSeparatorId } from '~/utils/boardLayout'
import { wrapIndex } from '~/utils/focusNav'
import { neighbour } from '~/composables/useFocusNav'

const { t } = useI18n()
const appStore = useAppStore()
const projectStore = useProjectStore()
const appSettings = useAppSettingsStore()

const boardRef = ref(null)
const orphansRef = ref(null)
const groupsOuterRef = ref(null)
const scrollRef = ref(null)
// The board is one Tab stop; the arrow keys and the D-pad move inside it.
useRovingFocus(scrollRef, '.Soundbtn, .sound-group__toggle')
const shieldRef = ref(null)
const bulkBarRef = ref(null)
const bulkColorOpen = ref(false)
const bulkBarHeight = ref(0)
const marqueeRect = ref(null)
let outerSortable = null
/** The board element the drag lists were last bound to. */
let boundBoardEl = null
/** @type {import('sortablejs').default[]} */
const innerSortables = []
/** @type {ResizeObserver | null} */
let bulkBarObserver = null
/** @type {{ x: number, y: number, pointerId: number } | null} */
let marqueeStart = null
let skipOutsideDeselect = false
const MARQUEE_THRESHOLD = 4

const showPlayer = computed(() => projectStore.configFile?.settings?.showPlayer !== false)
const playerLarge = computed(() => projectStore.configFile?.settings?.playerLarge === true)

const loadingPaths = reactive(new Set())
const uniformHeight = ref(0)
const bulkOverride = ref({})
const bulkTab = ref('')
const bulkBaseColors = computed(() => {
  void appStore.multiSelectActive
  const s = projectStore.configFile?.settings
  void s?.theme
  void s?.btnBg
  void s?.btnBorder
  void s?.primaryColor
  return resolveEffectiveColors(bulkOverride.value || {}, 'button')
})

const currentTab = computed(() => appStore.currentTab)
/** Running playback progress by sound path (see `~/utils/soundProgress`). */
const progressByPath = reactive(new Map())
const windowFocused = ref(true)

/** Path → sound, so events naming a path do not scan the file list. */
const fileByPath = computed(() => new Map((projectStore.configFile?.files ?? []).map((f) => [f.path, f])))

// In a folder project a sound's file moves with its tab and group, and an
// undo moves it back: the selection follows it by the sound's id. Sounds that
// are gone (deleted, another project) leave the selection.
watch(fileByPath, (now, before) => {
  const byId = new Map([...now.values()].map((f) => [f.id, f.path]))
  const moved = new Map()
  for (const [path, f] of before) {
    const to = now.has(path) ? undefined : byId.get(f.id)
    if (to) moved.set(path, to)
  }
  appStore.followSoundPaths(moved, (path) => now.has(path))
})

const missingSet = computed(() => new Set(projectStore.missingPaths ?? []))
const selectedSet = computed(() => (
  appStore.multiSelectActive ? new Set(appStore.selectedSoundPaths) : new Set()
))
const tagsById = computed(() => new Map((projectStore.configFile?.tags ?? []).map((t) => [t.id, t])))

/** How many tag badges fit; read from the CSS button width once per board layout. */
const badgeCap = ref(3)
function measureBadgeCap() {
  if (typeof document === 'undefined') return
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--btn_width')
  const rem = parseFloat(raw) || 17.6
  badgeCap.value = rem < 8 ? 1 : rem < 12 ? 2 : 3
}
measureBadgeCap()

// Read per key inside each SoundButton. The board template must not read
// these: one play, load or selection would re-render every button on the tab.
provide(BOARD_STATE_KEY, {
  progress: progressByPath,
  loading: loadingPaths,
  missing: missingSet,
  selected: selectedSet,
  tagsById,
  badgeCap: computed(() => badgeCap.value),
})

const sortMode = computed(() => {
  const m = projectStore.configFile?.settings?.sortMode
  return m === 'name' || m === 'added' || m === 'duration' || m === 'size' ? m : 'user'
})
const groupedLayout = computed(() => sortMode.value === 'user')

const JSONFile = computed(() => {
  const tab = currentTab.value
  const filesToFilter = projectStore.visibleFiles ?? projectStore.configFile?.files
  const inTab = (filesToFilter ?? []).filter((sound) => sound.tabs?.includes(tab))
  if (sortMode.value === 'user') {
    const sortByIndex =
      tab === 'All'
        ? (a, b) => a.index - b.index
        : (a, b) => (a.tabIndexes?.[tab] ?? 0) - (b.tabIndexes?.[tab] ?? 0)
    return inTab.slice().sort(sortByIndex)
  }
  return inTab.slice().sort((a, b) => {
    if (sortMode.value === 'name') {
      return (a.name ?? '').localeCompare(b.name ?? '', undefined, { sensitivity: 'base' })
    }
    if (sortMode.value === 'added') return (b.addedAt ?? 0) - (a.addedAt ?? 0)
    if (sortMode.value === 'duration') return (a.durationSecs ?? 0) - (b.durationSecs ?? 0)
    if (sortMode.value === 'size') return (a.fileSize ?? 0) - (b.fileSize ?? 0)
    return 0
  })
})

/** The search and the filters leave nothing on this tab. */
const nothingFound = computed(() => appStore.boardFiltered && JSONFile.value.length === 0)
/** Sounds that match but are on other tabs. */
const matchesElsewhere = computed(() => (currentTab.value === 'All' ? 0 : (projectStore.visibleFiles ?? []).length))

const Settings = computed(() => projectStore.configFile?.settings)

const tabTransition = computed(() => normalizeTabTransition(Settings.value?.tabTransition))
const slideDir = ref('left')
const tabOrderNames = computed(() => [
  'All',
  ...(projectStore.configFile?.tabList ?? []).map((t) => t.name),
])

watch(currentTab, (next, prev) => {
  const order = tabOrderNames.value
  const a = order.indexOf(prev)
  const b = order.indexOf(next)
  if (a < 0 || b < 0 || a === b) return
  slideDir.value = b > a ? 'left' : 'right'
})

const tabTransitionName = computed(() => {
  const t = tabTransition.value
  if (t === 'none') return ''
  if (t === 'slide') return slideDir.value === 'left' ? 'tab-slide-left' : 'tab-slide-right'
  if (t === 'fade') return 'tab-fade'
  return 'tab-stagger'
})

const tabTransitionMode = computed(() => {
  const t = tabTransition.value
  return t === 'fade' || t === 'stagger' ? 'out-in' : undefined
})

const tabTransitionDuration = computed(() => {
  if (tabTransition.value === 'stagger') return { enter: 380, leave: 380 }
  return undefined
})

const tabEntry = computed(() =>
  (projectStore.configFile?.tabList ?? []).find((t) => t.name === currentTab.value),
)

const tabButtonAlign = computed(() => tabEntry.value?.buttonAlign ?? 'left')

function resolveAlign(sep) {
  return sep?.buttonAlign ?? tabButtonAlign.value
}

function alignClassFor(sep) {
  const a = resolveAlign(sep)
  return {
    'sound-align--left': a === 'left',
    'sound-align--center': a === 'center',
    'sound-align--right': a === 'right',
  }
}

const orphanAlignClass = computed(() => alignClassFor(null))

function groupCardStyle(sep) {
  const style = {}
  if (sep.borderColor) style['--group-border'] = sep.borderColor
  if (sep.bgColor) style['--group-bg'] = sep.bgColor
  return style
}

function groupName(sep) {
  return sep.name?.trim() || t('contextMenu.untitledGroup')
}

function tabOrder(sound) {
  return currentTab.value === 'All' ? sound.index : (sound.tabIndexes?.[currentTab.value] ?? 0)
}

/** Orphans + group sections for the current tab, positional membership. */
const displaySections = computed(() => {
  const sounds = JSONFile.value ?? []
  if (!groupedLayout.value) {
    return [{ kind: 'orphans', sounds }]
  }
  const seps = (projectStore.separators ?? [])
    .filter((s) => s.tab === currentTab.value)
    .slice()
    .sort((a, b) => a.position - b.position)

  if (seps.length === 0) {
    return [{ kind: 'orphans', sounds }]
  }

  const orphans = []
  const groups = seps.map((sep) => ({ kind: 'group', sep, sounds: [] }))

  for (const sound of sounds) {
    const order = tabOrder(sound)
    let placed = false
    for (let i = 0; i < seps.length; i++) {
      const start = seps[i].position
      const end = i + 1 < seps.length ? seps[i + 1].position : Number.POSITIVE_INFINITY
      if (order >= start && order < end) {
        groups[i].sounds.push(sound)
        placed = true
        break
      }
    }
    if (!placed) orphans.push(sound)
  }

  return [{ kind: 'orphans', sounds: orphans }, ...groups]
})

const orphanSounds = computed(() => displaySections.value.find((s) => s.kind === 'orphans')?.sounds ?? [])
const groupSections = computed(() => displaySections.value.filter((s) => s.kind === 'group'))

// ── Folding groups ──────────────────────────────────────────────────────────
/** Folded groups a dragged sound rested on: open until the drag ends. */
const openedByDrag = reactive(new Set())
/** Groups folded up while a search shows its hits. Forgotten with the search. */
const foldedInSearch = reactive(new Set())
watch(() => appStore.boardFiltered, () => foldedInSearch.clear())

/** A search opens every group with hits, or they would stay out of sight. */
function isOpen(sep) {
  if (appStore.boardFiltered) return !foldedInSearch.has(sep.id)
  return !sep.collapsed || openedByDrag.has(sep.id)
}

function toggleGroup(sep) {
  groupLayout.slide()
  if (appStore.boardFiltered) {
    if (!foldedInSearch.delete(sep.id)) foldedInSearch.add(sep.id)
    return
  }
  projectStore.setGroupsCollapsed([sep.id], !sep.collapsed)
}

function onGroupToggle(sep) {
  if (!dragGuard) toggleGroup(sep)
}

const separatorById = (id) => (projectStore.separators ?? []).find((s) => s.id === id)
const groupLayout = useGroupLayout({
  outer: groupsOuterRef,
  widthOf: (id) => separatorById(id)?.width,
  foldedOf: (id) => {
    const sep = separatorById(id)
    return !!sep && !isOpen(sep)
  },
  // null, not undefined: from the web UI the change travels as JSON.
  setWidth: (id, width) => projectStore.updateSeparator(id, { width: width ?? null }),
  arrange: () => freeLayout.arrange(),
  anyWidth: () => freeLayoutOn.value,
})

// ── Buttons placed by hand ──────────────────────────────────────────────────
const freePlacement = computed(() => !isRemote && Settings.value?.freePlacement === true)
/** Hits of a search line up: with the gaps of the others they would be hard to find. */
const freeLayoutOn = computed(() => freePlacement.value && groupedLayout.value && !appStore.boardFiltered)
const ALIGN = { left: 0, center: 0.5, right: 1 }
const freeLayout = useFreeLayout({
  active: freeLayoutOn,
  board: boardRef,
  scroll: scrollRef,
  spotOf: (path) => fileByPath.value.get(path)?.tabSpots?.[currentTab.value],
  heightOf: (id) => separatorById(id)?.height,
  alignOf: (id) => ALIGN[resolveAlign(separatorById(id))] ?? 0,
  setHeight: (id, height) => projectStore.updateSeparator(id, { height: height ?? null }),
  place: (layout, spots) => projectStore.placeSounds(currentTab.value, layout, spots),
  canDrag: () => !reorderDisabled() && !appStore.movingSoundPath,
  carriedWith: selectedBeside,
  headAt: groupHeadAt,
  onDragStart: () => {
    dragGuard = true
    watchDragOverGroups(true)
  },
  onDragEnd: (intoId) => {
    watchDragOverGroups(false)
    settleOpenedGroups(intoId)
    setTimeout(() => { dragGuard = false }, 0)
  },
  onClick: (path, e) => {
    const sound = fileByPath.value.get(path)
    if (sound) activateSound(sound, e)
  },
  relayout: () => groupLayout.relayout(),
})
/** Everything that decides where a button stands, apart from its size. */
const freeSignature = computed(() => {
  if (!freeLayoutOn.value) return ''
  const tab = currentTab.value
  const sounds = allDisplaySounds.value.map((s) => [s.path, s.tabSpots?.[tab]?.x, s.tabSpots?.[tab]?.y].join(':'))
  const groups = groupSections.value.map((sec) => [sec.sep.id, sec.sep.height, resolveAlign(sec.sep)].join(':'))
  return [tabButtonAlign.value, ...groups, ...sounds].join('|')
})
watch(
  [
    () => groupSections.value.map((sec) => [sec.sep.id, sec.sep.width ?? 0, isOpen(sec.sep), sec.sounds.length].join(':')).join('|'),
    freeSignature,
  ],
  () => {
    groupLayout.observe()
    groupLayout.playFolds()
    groupLayout.relayout()
  },
  { flush: 'post' },
)

const staggerIndexByKey = computed(() => {
  const map = {}
  let i = 0
  for (const s of orphanSounds.value) map[s.path] = i++
  for (const sec of groupSections.value) {
    for (const s of sec.sounds) map[s.path] = i++
  }
  return map
})

/** What a range selection runs over: the sounds that can be seen. */
const openDisplaySounds = computed(() => displaySections.value
  .filter((sec) => sec.kind === 'orphans' || isOpen(sec.sep))
  .flatMap((sec) => sec.sounds))

const allDisplaySounds = computed(() => {
  const out = []
  for (const sec of displaySections.value) {
    for (const s of sec.sounds) out.push(s)
  }
  return out
})

function reorderDisabled() {
  return projectStore.configFile?.settings?.allowReorder === false
    || !groupedLayout.value
    // Lined up for a search, a button has no place to be dragged to.
    || (freePlacement.value && !freeLayoutOn.value)
}
/** Drives the grab cursor on group names: shown only where a drag would work. */
const canReorder = computed(() => !reorderDisabled())

// ── Moving a sound without a pointer ────────────────────────────────────────
// "Move" in a sound's context menu picks it up; the arrow keys (or the D-pad,
// which useFocusNav hands over as arrow keys) move it one neighbour at a
// time, Enter puts it down and Escape takes every step back.
const MOVE_KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }
let moveSteps = 0
const moveAnnouncement = ref('')
const moveHint = computed(() => {
  const sound = fileByPath.value.get(appStore.movingSoundPath)
  return sound ? t('soundboard.moveStart', { name: sound.name }) : ''
})

function soundEl(path) {
  return [...(scrollRef.value?.querySelectorAll('.Soundbtn') ?? [])]
    .find((el) => el.getAttribute('data-sound-path') === path) ?? null
}

function focusSound(path) {
  const el = soundEl(path)
  if (!el) return
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function finishMove(cancel) {
  const path = appStore.movingSoundPath
  if (!path) return
  const name = fileByPath.value.get(path)?.name ?? ''
  if (cancel) for (let i = 0; i < moveSteps; i++) projectStore.undo()
  moveSteps = 0
  appStore.endSoundMove()
  moveAnnouncement.value = t(cancel ? 'soundboard.moveCancelled' : 'soundboard.moveDone', { name })
  nextTick(() => focusSound(path))
}

async function onMoveKey(sound, e) {
  const dir = MOVE_KEYS[e.key]
  if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    finishMove(e.key === 'Escape')
    return
  }
  if (e.key === 'Tab') {
    finishMove(false)
    return
  }
  if (!dir) return
  e.preventDefault()
  e.stopPropagation()
  if (freeLayoutOn.value) {
    if (!freeLayout.step(sound.path, dir)) return
    moveSteps++
    await nextTick()
    focusSound(sound.path)
    return
  }
  // Sounds in a folded group cannot be seen, so nothing moves in between them.
  const all = [...(scrollRef.value?.querySelectorAll('.Soundbtn') ?? [])].filter((el) => !el.closest('[inert]'))
  const self = all.find((el) => el.getAttribute('data-sound-path') === sound.path)
  if (!self) return
  let target = neighbour(self, all.filter((el) => el !== self), dir)
  // Past the end of a row the sound goes on to the next one, as the focus does.
  if (!target && (dir === 'left' || dir === 'right')) {
    const next = wrapIndex(all.length, all.indexOf(self), dir)
    target = next >= 0 ? all[next] : null
  }
  if (!target) return
  // Taking the neighbour's place: after it going right or down, before it
  // going left or up. Either way the sound lands where the neighbour was.
  const layout = moveInLayout(layoutFromDom(), sound.path, target.getAttribute('data-sound-path'), dir === 'right' || dir === 'down')
  if (!layout) return
  projectStore.applyBoardLayout(currentTab.value, layout)
  moveSteps++
  await nextTick()
  focusSound(sound.path)
}

/** The width handle of the group with the focus is a Tab stop; the board would have dozens otherwise. */
function offerResizeHandle(target) {
  const card = target instanceof Element ? target.closest('.sound-group') : null
  for (const el of scrollRef.value?.querySelectorAll('.sound-group__resize') ?? []) {
    el.setAttribute('tabindex', card?.contains(el) ? '0' : '-1')
  }
}

/** The focus went somewhere else (a click, Tab): the sound stays where it is now. */
function onMoveFocusIn(e) {
  offerResizeHandle(e.target)
  const path = appStore.movingSoundPath
  if (!path) return
  const el = e.target instanceof Element ? e.target.closest('.Soundbtn') : null
  if (el?.getAttribute('data-sound-path') !== path) finishMove(false)
}

watch(() => appStore.movingSoundPath, async (path) => {
  moveSteps = 0
  if (!path) return
  if (reorderDisabled() || !fileByPath.value.has(path)) {
    appStore.endSoundMove()
    return
  }
  moveAnnouncement.value = moveHint.value
  await nextTick()
  focusSound(path)
})
// A tab switch while a sound is picked up puts it down.
watch(currentTab, () => {
  freeLayout.cancel()
  finishMove(false)
})

// Dead zone before a press becomes a drag; an unsteady pointer (VR controller)
// would otherwise start one on nearly every click. A finger has to rest a
// moment first, so that swiping the board scrolls it instead of moving sounds.
const touchDrag = { delay: 120, delayOnTouchOnly: true, fallbackTolerance: DRAG_TOLERANCE_PX }

/** Follows each press on the board so a drag that went nowhere can count as a click. */
const press = createPressTracker()
let detachPress = null

function syncSortableDisabled() {
  const disabled = reorderDisabled()
  outerSortable?.option('disabled', disabled)
  for (const s of innerSortables) s.option('disabled', disabled)
}

function destroySortables() {
  outerSortable?.destroy()
  outerSortable = null
  while (innerSortables.length) {
    innerSortables.pop()?.destroy()
  }
}

function revertDom(evt) {
  const { oldIndex, item, from } = evt
  if (oldIndex == null || !item || !from) return
  // Cross-list drops already reparented `item` onto `to`. Pull it from
  // wherever it is now, then put it back in `from` at oldIndex.
  try {
    item.parentNode?.removeChild(item)
  } catch { /* detached */ }
  const anchor = from.children[oldIndex] ?? null
  if (anchor !== item) from.insertBefore(item, anchor)
}

function layoutFromDom() {
  const orphans = [...(orphansRef.value?.querySelectorAll('[data-sound-path]') ?? [])]
    .map((el) => el.getAttribute('data-sound-path'))
    .filter(Boolean)
  const groups = []
  for (const card of groupsOuterRef.value?.children ?? []) {
    const id = card.getAttribute('data-sep-id')
    if (!id) continue
    const body = card.querySelector('.sound-group__body')
    const paths = [...(body?.querySelectorAll('[data-sound-path]') ?? [])]
      .map((el) => el.getAttribute('data-sound-path'))
      .filter(Boolean)
    groups.push({ id, paths })
  }
  return { orphans, groups }
}

/** Groups beside each other trade places sideways, the others up and down. */
function outerDirection(evt, target, dragEl) {
  const a = target?.getBoundingClientRect?.()
  const b = dragEl?.getBoundingClientRect?.()
  if (!a || !b) return 'vertical'
  return a.left >= b.right || b.left >= a.right ? 'horizontal' : 'vertical'
}

function onOuterEnd(evt) {
  setTimeout(() => { dragGuard = false }, 0)
  const { oldIndex, newIndex } = evt
  if (oldIndex === newIndex || oldIndex == null || newIndex == null) {
    // As with a sound button: a press that barely moved was a click.
    const sep = separatorById(evt.item?.getAttribute('data-sep-id'))
    if (sep && press.wasClick()) toggleGroup(sep)
    return
  }
  revertDom(evt)
  const ids = groupSections.value.map((s) => s.sep.id)
  const arr = ids.slice()
  const [moved] = arr.splice(oldIndex, 1)
  arr.splice(newIndex, 0, moved)
  projectStore.moveGroupWithMembers(currentTab.value, arr)
  nextTick(() => groupLayout.relayout())
}

/** A dragged sound that rests on a folded group this long opens it. */
const OPEN_ON_DRAG_MS = 500
/** The group whose header a dragged sound is over. Dropped there it goes to the top of the group. */
const dropGroupId = ref(null)
let hoverTimer = 0

function groupHeadAt(e) {
  if (e?.clientX == null) return null
  const head = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.sound-group__head')
  return head?.closest('.sound-group')?.getAttribute('data-sep-id') ?? null
}

function onDragOverGroups(e) {
  const id = groupHeadAt(e)
  if (id === dropGroupId.value) return
  dropGroupId.value = id
  clearTimeout(hoverTimer)
  const sep = id && separatorById(id)
  if (sep && !isOpen(sep)) {
    hoverTimer = setTimeout(() => {
      groupLayout.slide()
      openedByDrag.add(id)
    }, OPEN_ON_DRAG_MS)
  }
}

function watchDragOverGroups(on) {
  window.removeEventListener('pointermove', onDragOverGroups, true)
  clearTimeout(hoverTimer)
  dropGroupId.value = null
  if (on) window.addEventListener('pointermove', onDragOverGroups, { capture: true, passive: true })
}

/** The drag is over: the group the sound went into stays open, the others fold again. */
function settleOpenedGroups(intoId) {
  if (!openedByDrag.size) return
  groupLayout.slide()
  if (intoId && openedByDrag.has(intoId)) projectStore.setGroupsCollapsed([intoId], false)
  openedByDrag.clear()
}

/** Paths carried along with the dragged button (multi-select), board order, excluding it. */
let dragCarried = []
/** True from drag start until the click/pointerup that ends it has been dispatched. */
let dragGuard = false
const dragAwayPaths = reactive(new Set())

/** The rest of the selection when `path` is part of one, in board order. */
function selectedBeside(path) {
  const selected = appStore.selectedSoundPaths
  if (!appStore.multiSelectActive || !path || !selected.includes(path) || selected.length < 2) return []
  const set = new Set(selected)
  return allDisplaySounds.value
    .map((s) => s.path)
    .filter((p) => p !== path && set.has(p))
}

function onInnerStart(evt) {
  dragGuard = true
  watchDragOverGroups(true)
  dragCarried = selectedBeside(evt.item?.getAttribute('data-sound-path'))
  if (!dragCarried.length) return
  buildDragStack(dragCarried)
  for (const p of dragCarried) dragAwayPaths.add(p)
}

const STACK_MAX = 6
const STACK_STEP_PX = 8
/** @type {HTMLElement[]} */
let stackCards = []
let stackRaf = 0

/** Fan copies of the carried buttons out behind Sortable's ghost. */
function buildDragStack(paths) {
  const ghost = Sortable.ghost
  if (!ghost) return
  const root = boardRef.value
  const shown = paths.slice(0, STACK_MAX)
  shown.forEach((p, i) => {
    const src = root?.querySelector(`.Soundbtn[data-sound-path="${CSS.escape(p)}"]`)
    if (!src) return
    const card = src.cloneNode(true)
    card.classList.remove('drag-over', 'sound-drag-away', 'sortable-chosen')
    card.classList.add('sortable-fallback', 'sound-drag-stack__card')
    Object.assign(card.style, {
      position: ghost.style.position || 'fixed',
      top: ghost.style.top,
      left: ghost.style.left,
      width: ghost.style.width,
      height: ghost.style.height,
      margin: '0',
      boxSizing: 'border-box',
      pointerEvents: 'none',
      transition: 'none',
      zIndex: String(99999 - i),
    })
    document.body.appendChild(card)
    stackCards.push(card)
  })
  const rest = paths.length - shown.length
  if (rest > 0) {
    const badge = document.createElement('span')
    badge.className = 'sound-drag-stack__count'
    badge.textContent = `+${rest}`
    ghost.appendChild(badge)
  }
  const follow = () => {
    const t = ghost.style.transform || ''
    stackCards.forEach((card, i) => {
      const d = (i + 1) * STACK_STEP_PX
      card.style.transform = `${t} translate(${d}px, ${d}px)`
    })
    stackRaf = requestAnimationFrame(follow)
  }
  follow()
}

function endDragStack() {
  cancelAnimationFrame(stackRaf)
  stackRaf = 0
  for (const card of stackCards) card.remove()
  stackCards = []
  dragAwayPaths.clear()
}

/** Replace the dragged path with the whole selection block at its drop slot. */
function withCarried(layout, draggedPath) {
  const carried = new Set(dragCarried)
  const block = allDisplaySounds.value
    .map((s) => s.path)
    .filter((p) => p === draggedPath || carried.has(p))
  const place = (paths) => paths.flatMap((p) => {
    if (p === draggedPath) return block
    return carried.has(p) ? [] : [p]
  })
  return {
    orphans: place(layout.orphans),
    groups: layout.groups.map((g) => ({ id: g.id, paths: place(g.paths) })),
  }
}

function onInnerEnd(evt) {
  const carried = dragCarried.length > 0
  endDragStack()
  watchDragOverGroups(false)
  setTimeout(() => { dragGuard = false }, 0)
  const { oldIndex, newIndex, from, to } = evt
  const headId = groupHeadAt(evt.originalEvent)
  settleOpenedGroups(headId ?? to?.getAttribute('data-section-id'))
  if (!carried && !headId && from === to && (oldIndex === newIndex || oldIndex == null || newIndex == null)) {
    dragCarried = []
    // Nothing moved and the pointer barely did: this was a click that
    // SortableJS took for a drag. The browser's own click is swallowed (by
    // SortableJS or by dragGuard), so run the action here.
    if (press.wasClick()) {
      const sound = fileByPath.value.get(evt.item?.getAttribute('data-sound-path'))
      if (sound) activateSound(sound, evt.originalEvent)
    }
    return
  }
  // Read target layout from DOM *before* revert (Sortable already moved the node).
  let layout = layoutFromDom()
  const draggedPath = evt.item?.getAttribute('data-sound-path')
  if (headId && draggedPath) {
    layout = {
      orphans: layout.orphans.filter((p) => p !== draggedPath),
      groups: layout.groups.map((g) => {
        const paths = g.paths.filter((p) => p !== draggedPath)
        return { id: g.id, paths: g.id === headId ? [draggedPath, ...paths] : paths }
      }),
    }
  }
  if (carried && draggedPath) layout = withCarried(layout, draggedPath)
  dragCarried = []
  revertDom(evt)
  projectStore.applyBoardLayout(currentTab.value, layout)
}

function bindInnerSortable(el) {
  if (!el) return
  const s = Sortable.create(el, {
    group: { name: 'sounds', pull: true, put: true },
    animation: 180,
    forceFallback: true,
    fallbackOnBody: true,
    ...touchDrag,
    disabled: reorderDisabled(),
    draggable: '.Soundbtn',
    ghostClass: 'drag-over',
    emptyInsertThreshold: 48,
    swapThreshold: 0.65,
    // A button coming from another list (group) is checked in "inverted"
    // mode, where by default only the outer edges of the button under the
    // pointer count: held over its middle nothing happened, and dropping a
    // sound into another group looked broken. With 1 the half under the
    // pointer decides: left half before it, right half after it.
    invertedSwapThreshold: 1,
    onStart: onInnerStart,
    onEnd: onInnerEnd,
  })
  innerSortables.push(s)
}

function setupSortables(retry = true) {
  destroySortables()
  if (!groupsOuterRef.value || !orphansRef.value) {
    if (retry) nextTick(() => setupSortables(false))
    return
  }
  boundBoardEl = boardRef.value

  outerSortable = Sortable.create(groupsOuterRef.value, {
    animation: 180,
    forceFallback: true,
    fallbackOnBody: true,
    ...touchDrag,
    disabled: reorderDisabled(),
    draggable: '.sound-group',
    handle: '.sound-group__head',
    ghostClass: 'drag-over',
    direction: outerDirection,
    swapThreshold: 0.65,
    onStart: () => { dragGuard = true },
    // Placed before SortableJS animates the others to where they are now.
    onChange: () => groupLayout.relayout(),
    onEnd: onOuterEnd,
  })

  // Buttons placed by hand are dragged by `useFreeLayout`.
  if (freePlacement.value) return
  bindInnerSortable(orphansRef.value)
  groupsOuterRef.value.querySelectorAll('.sound-group__body').forEach((el) => {
    bindInnerSortable(el)
  })
}

onMounted(() => {
  nextTick(() => {
    setupSortables()
    warmTabSounds()
  })
})

onUnmounted(() => {
  endDragStack()
  watchDragOverGroups(false)
  destroySortables()
  gifObserver?.disconnect()
  gifObserver = null
  if (visibilityFrame) cancelAnimationFrame(visibilityFrame)
  scrollRef.value?.removeEventListener('scroll', onBoardScroll)
  clearTimeout(scrollIdleTimer)
  detachPress?.()
  detachPress = null
  bulkBarObserver?.disconnect()
  bulkBarObserver = null
  endMarqueeListeners()
  clearTimeout(warmTimer)
  warmTimer = null
})

const gifPlayOnHover = computed(() => Settings.value?.gifPlayOnHover !== false)
const preloadGifs = computed(() => Settings.value?.preloadGifs === true)
// Read per key inside each SoundButton (see provide below). The board template
// must not read these: one button scrolling into view would otherwise
// re-render every button on the tab.
const visibleByPath = reactive({})
const gifUrls = reactive({})
let gifObserver = null
provide(BOARD_GIF_KEY, { visibleByPath, gifUrls })

/** Same for every button; per-button visibility is checked in SoundButton. */
const gifAnimateAlways = computed(() => windowFocused.value && !gifPlayOnHover.value)
const gifAnimateOnHover = computed(() => windowFocused.value && gifPlayOnHover.value)

async function loadGifIds(ids) {
  const path = projectStore.currentProjectPath
  if (!path) return
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return
  // Rust extracts the blobs to files; only paths come back over IPC.
  await ensureGifUrls(path, unique)
  for (const id of unique) {
    if (gifUrls[id]) continue
    const urls = peekGifUrls(id)
    if (urls) gifUrls[id] = urls
  }
}

async function loadVisibleGifs() {
  if (preloadGifs.value) {
    await loadAllGifs()
    return
  }
  const ids = []
  for (const sound of allDisplaySounds.value) {
    if (!sound.gifId || gifUrls[sound.gifId]) continue
    if (!visibleByPath[sound.path]) continue
    ids.push(sound.gifId)
  }
  await loadGifIds(ids)
}

async function loadAllGifs() {
  const ids = (projectStore.configFile?.files ?? []).map((f) => f.gifId).filter(Boolean)
  await loadGifIds(ids)
}

/**
 * Pre-decode the current tab so the first press is instant and the audio
 * callback only ever copies samples. Rust caps RAM use itself, so the only
 * reason to limit the list here is to avoid a decode burst on huge tabs.
 */
const WARM_LIMIT = 96
let warmTimer = null
let warmedSignature = ''

function warmTabSounds() {
  if (isRemote) return
  const paths = allDisplaySounds.value.map((s) => s.path).filter(Boolean).slice(0, WARM_LIMIT)
  if (!paths.length) return
  const signature = paths.join('|')
  if (signature === warmedSignature) return
  warmedSignature = signature

  clearTimeout(warmTimer)
  warmTimer = setTimeout(() => {
    const maxSize = Settings.value?.cacheMaxSizeMib ?? 256
    const maxEntry = Settings.value?.cacheMaxEntryMib ?? 128
    invoke('set_cache_config', { maxSizeMib: maxSize, maxEntryMib: maxEntry }).catch(() => {})
    invoke('warm_sound_cache', {
      paths,
      deviceName: appSettings.outputSource || 'default',
      hostName: appSettings.outputHost || null,
    }).catch((e) => console.error('Sound prewarm failed', e))
  }, 400)
}

// Visibility changes arrive in bursts while scrolling. Collect them and apply
// once per frame; then fetch only GIFs not resolved yet. Off-screen buttons
// keep their poster URL (a file path), so scrolling back costs nothing — the
// old release-on-leave made every pass re-request and re-decode each image.
const pendingVisibility = new Map()
let visibilityFrame = 0

function flushVisibility() {
  visibilityFrame = 0
  let gained = false
  for (const [path, on] of pendingVisibility) {
    if (on) {
      if (!visibleByPath[path]) {
        visibleByPath[path] = true
        gained = true
      }
    } else if (visibleByPath[path]) {
      delete visibleByPath[path]
    }
  }
  pendingVisibility.clear()
  if (gained) loadVisibleGifs()
}

function setupGifObserver() {
  gifObserver?.disconnect()
  pendingVisibility.clear()
  if (visibilityFrame) cancelAnimationFrame(visibilityFrame)
  visibilityFrame = 0
  const root = boardRef.value?.closest('.SoundContainer__scroll') || null
  gifObserver = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const path = e.target.getAttribute('data-sound-path')
        if (path) pendingVisibility.set(path, e.isIntersecting)
      }
      if (!visibilityFrame) visibilityFrame = requestAnimationFrame(flushVisibility)
    },
    // Load a bit ahead of the viewport so posters are ready when they arrive.
    { root, rootMargin: '240px 0px', threshold: 0 },
  )
  nextTick(() => {
    boardRef.value?.querySelectorAll('.Soundbtn').forEach((el) => gifObserver.observe(el))
  })
}

watch(
  [() => Settings.value?.allowReorder, () => appStore.multiSelectActive, groupedLayout, freePlacement, freeLayoutOn],
  () => {
    syncSortableDisabled()
    if (groupedLayout.value) nextTick(() => setupSortables())
    else destroySortables()
  },
)

watch(
  () => appStore.multiSelectActive,
  (on) => {
    if (!on) {
      bulkColorOpen.value = false
      cancelMarquee()
      const edge = scrollRef.value?.getBoundingClientRect().top ?? 0
      const first = [...(boardRef.value?.querySelectorAll('.Soundbtn') ?? [])].find((el) => el.getBoundingClientRect().top >= edge)
      holdInPlace(first, () => { bulkBarHeight.value = 0 })
    }
  },
)

watch(bulkBarRef, (el) => {
  bulkBarObserver?.disconnect()
  bulkBarObserver = null
  if (!el || typeof ResizeObserver === 'undefined') {
    if (!el) bulkBarHeight.value = 0
    return
  }
  bulkBarObserver = new ResizeObserver(() => {
    bulkBarHeight.value = el.offsetHeight
  })
  bulkBarObserver.observe(el)
  bulkBarHeight.value = el.offsetHeight
})

function updateUniformHeight() {
  if (!Settings.value?.uniformButtonHeight) {
    uniformHeight.value = 0
    return
  }
  uniformHeight.value = 0
  nextTick(() => {
    const el = boardRef.value
    if (!el) return
    const buttons = [...el.querySelectorAll('.Soundbtn')]
    if (!buttons.length) return
    // `min-height` is without the padding and the border, which all of them share.
    const box = getComputedStyle(buttons[0])
    const edges = [box.paddingTop, box.paddingBottom, box.borderTopWidth, box.borderBottomWidth]
      .reduce((sum, value) => sum + (parseFloat(value) || 0), 0)
    uniformHeight.value = Math.max(0, ...buttons.map((b) => b.offsetHeight)) - edges
  })
}

const tabOptions = computed(() => (projectStore.configFile?.tabList ?? []).map((tab) => tab.name).filter(Boolean))
const bulkTabOptions = computed(() => [
  { value: '', label: t('bulk.moveToTab') },
  ...tabOptions.value.map((name) => ({ value: name, label: name })),
])

function pickBulkTab(value) {
  bulkTab.value = value
  applyBulkTab()
}

// Values of the group list that are not a group id.
const BULK_NO_GROUP = '\u0000none'
const BULK_NEW_GROUP = '\u0000new'
const bulkGroupOptions = computed(() => [
  { value: '', label: t('bulk.moveToGroup') },
  ...groupSections.value.map((sec) => ({
    value: sec.sep.id,
    label: sec.sep.name?.trim() || t('contextMenu.untitledGroup'),
  })),
  { value: BULK_NO_GROUP, label: t('contextMenu.noGroup') },
  { value: BULK_NEW_GROUP, label: t('contextMenu.newGroup') },
])

/** Selected sounds into one group: an existing one, a new one, or none. */
function pickBulkGroup(value) {
  const paths = appStore.selectedSoundPaths
  if (!value || !paths.length) return
  const target = value === BULK_NO_GROUP
    ? null
    : value === BULK_NEW_GROUP
      ? { id: newSeparatorId(), create: true }
      : { id: value }
  projectStore.moveSoundsToGroup(currentTab.value, paths, target)
}

const boardSignature = computed(() => {
  const parts = []
  for (const sec of displaySections.value) {
    if (sec.kind === 'orphans') {
      parts.push('o:' + sec.sounds.map((s) => s.path).join(','))
    } else {
      parts.push('g:' + sec.sep.id + ':' + sec.sounds.map((s) => s.path).join(','))
    }
  }
  return parts.join('|')
})

watch(
  [
    boardSignature,
    () => (projectStore.configFile?.files ?? []).map((f) => f.gifId || '').join('|'),
  ],
  () => {
    for (const f of projectStore.configFile.files) {
      if (!f.gifId || gifUrls[f.gifId]) continue
      const urls = peekGifUrls(f.gifId)
      if (urls) gifUrls[f.gifId] = urls
    }
    pruneBtnStyleCache()
    measureBadgeCap()
    scheduleBoardRefresh()
  },
  { flush: 'post' },
)

/**
 * Rebind drag lists and the visibility observer to the board's current DOM.
 * A tab switch asks for this from several places in one tick (tab watcher,
 * board signature, the new tab element mounting); it runs once.
 */
let boardRefreshQueued = false
function scheduleBoardRefresh() {
  if (boardRefreshQueued) return
  boardRefreshQueued = true
  nextTick(() => {
    boardRefreshQueued = false
    setupSortables()
    setupGifObserver()
    loadVisibleGifs()
    warmTabSounds()
  })
}

watch(currentTab, () => {
  destroySortables()
  gifObserver?.disconnect()
  gifObserver = null
  for (const k of Object.keys(visibleByPath)) delete visibleByPath[k]
  scheduleBoardRefresh()
})

// With an out-in tab transition (fade, stagger) the new tab's element only
// exists after the old one has left, later than the watchers above, and the
// ref passes through null on the way. Bind again whenever the board element
// is not the one the drag lists hold.
watch(boardRef, (el) => {
  if (el && el !== boundBoardEl) scheduleBoardRefresh()
}, { flush: 'post' })

watch(preloadGifs, (on) => {
  if (on) loadAllGifs()
})

watch(
  [() => Settings.value?.uniformButtonHeight, () => Settings.value?.fitButtonWidth, () => allDisplaySounds.value.length],
  () => updateUniformHeight(),
  { flush: 'post' },
)

function openSeparatorMenu(event, sep) {
  appStore.openContextMenu({
    x: event.clientX,
    y: event.clientY,
    type: 'separator',
    targetName: sep.id,
    targetIndex: -1,
  })
}

function openBoardMenu(event) {
  appStore.openContextMenu({
    x: event.clientX,
    y: event.clientY,
    type: 'board',
    targetName: appStore.currentTab,
    targetIndex: -1,
  })
}

/**
 * Style objects are cached per sound. A fresh object on every render would be a
 * changed prop for Vue even when nothing about the button moved, forcing the
 * whole board to patch whenever anything in the container re-rendered.
 */
const btnStyleCache = new Map()

/** Colours and stagger slot only. Playback progress is drawn by the button itself. */
function getBtnStyle(sound) {
  const si = staggerIndexByKey.value[sound.path]
  const signature = si + '|' + (sound.color ?? '')
  const cached = btnStyleCache.get(sound.path)
  if (cached && cached.signature === signature) return cached.style

  const style = {}
  if (si != null) style['--stagger-i'] = si
  const o = parseOverride(sound.color)
  if (o.bg) style['--color-btn'] = o.bg
  if (o.bgHover) style['--btn-bg-hover'] = o.bgHover
  if (o.text) style['--sound-text'] = o.text
  if (o.textHover) style['--btn-text-hover'] = o.textHover
  if (o.border) style['--btn-border'] = o.border
  if (o.borderHover) style['--btn-border-hover'] = o.borderHover

  btnStyleCache.set(sound.path, { signature, style })
  return style
}

function pruneBtnStyleCache() {
  const live = new Set((projectStore.configFile?.files ?? []).map((f) => f.path))
  for (const path of btnStyleCache.keys()) {
    if (!live.has(path)) btnStyleCache.delete(path)
  }
}

/** The menu of a selected sound is for the whole selection, in board order; of any other sound for that one. */
function menuTargets(sound) {
  const selected = selectedSet.value
  if (!selected.has(sound.path) || selected.size < 2) return [sound.path]
  const shown = allDisplaySounds.value.map((s) => s.path).filter((p) => selected.has(p))
  return [...new Set([...shown, ...selected])]
}

function openSoundMenu(event, sound) {
  const fileArrayIndex = projectStore.configFile.files.indexOf(sound)
  appStore.openContextMenu({
    x: event.clientX,
    y: event.clientY,
    type: 'sound',
    targetName: sound.name,
    targetIndex: fileArrayIndex,
    targetPaths: menuTargets(sound),
  })
}

function stopProgress(path) {
  progressByPath.delete(path)
}

function stopAllProgress() {
  progressByPath.clear()
}

function rememberedDuration(file) {
  const meta = Number(file?.durationSecs)
  return Number.isFinite(meta) && meta > 0 ? meta : 0
}

/**
 * Bring the buttons' progress in line with what the backend is playing.
 * `reconcileProgress` hands back the same object when nothing visible changed,
 * so an event only touches the buttons whose playback really moved.
 */
function syncProgress(list) {
  const files = fileByPath.value
  const now = Date.now()
  for (const snap of list || []) {
    const file = files.get(snap.path)
    if (!file || !file.active) continue
    const current = progressByPath.get(snap.path)
    const next = reconcileProgress(current, snap, rememberedDuration(file), now, !isRemote)
    if (next && next !== current) progressByPath.set(snap.path, next)
  }
}

let unlistenFinished = null
let unlistenPlaying = null

function syncWindowFocus() {
  windowFocused.value = !document.hidden && document.hasFocus()
}

// While the board moves under a resting pointer (wheel, or a controller stick
// mapped to the wheel), every button it passes would fire hover: style
// recalcs plus a GIF swap to its animated file. A single transparent element
// catches the pointer for the duration of the scroll. One element changes
// style; switching `pointer-events` on the board itself is inherited and
// restyled every button at each scroll start and stop — once per stick tick.
const SCROLL_IDLE_MS = 160
/** Pointer activity this soon after a scroll event is the scroll itself (laser jitter). */
const SCROLL_SETTLE_MS = 80
let scrollIdleTimer = 0
let lastScrollAt = 0

function dropShield() {
  clearTimeout(scrollIdleTimer)
  scrollIdleTimer = 0
  shieldRef.value?.classList.remove('is-on')
}

function onBoardScroll() {
  const shield = shieldRef.value
  const scroll = scrollRef.value
  if (!shield || !scroll) return
  lastScrollAt = performance.now()
  if (!scrollIdleTimer) {
    shield.style.setProperty('--shield-h', scroll.clientHeight + 'px')
    shield.classList.add('is-on')
  } else {
    clearTimeout(scrollIdleTimer)
  }
  scrollIdleTimer = setTimeout(dropShield, SCROLL_IDLE_MS)
}

/** The pointer is being aimed again: give the buttons back at once. */
function onShieldPointer() {
  if (performance.now() - lastScrollAt > SCROLL_SETTLE_MS) dropShield()
}

onMounted(async () => {
  document.addEventListener('focusin', onMoveFocusIn)
  scrollRef.value?.addEventListener('scroll', onBoardScroll, { passive: true })
  if (scrollRef.value) detachPress = press.attach(scrollRef.value)
  setupGifObserver()
  document.addEventListener('visibilitychange', syncWindowFocus)
  window.addEventListener('focus', syncWindowFocus)
  window.addEventListener('blur', syncWindowFocus)
  unlistenFinished = await listen('sound_finished', (event) => {
    const path = event.payload
    const idx = projectStore.configFile.files.findIndex((f) => f.path === path)
    if (idx !== -1) {
      stopProgress(path)
      loadingPaths.delete(path)
      projectStore.setActiveSound({ soundindex: idx, status: false })
    } else {
      stopAllProgress()
      projectStore.ReturnStatusAll()
    }
  })
  unlistenPlaying = await listen('playing_changed', (event) => {
    syncProgress(event.payload ?? [])
  })
  window.addEventListener(BOARD_EVENTS.play, onPlaySoundId)
  window.addEventListener(BOARD_EVENTS.stop, onStopSoundId)
  window.addEventListener(BOARD_EVENTS.stopAll, onHotkeyStopAll)
  document.addEventListener('pointerup', onOutsidePointerUp)
})

onUnmounted(() => {
  document.removeEventListener('focusin', onMoveFocusIn)
  stopAllProgress()
  document.removeEventListener('visibilitychange', syncWindowFocus)
  document.removeEventListener('pointerup', onOutsidePointerUp)
  window.removeEventListener('focus', syncWindowFocus)
  window.removeEventListener('blur', syncWindowFocus)
  if (unlistenFinished) unlistenFinished()
  if (unlistenPlaying) unlistenPlaying()
  window.removeEventListener(BOARD_EVENTS.play, onPlaySoundId)
  window.removeEventListener(BOARD_EVENTS.stop, onStopSoundId)
  window.removeEventListener(BOARD_EVENTS.stopAll, onHotkeyStopAll)
})

function playSoundById(soundId) {
  const sound = projectStore.configFile.files.find((f) => f.id === soundId)
  if (!sound) return
  if (projectStore.missingPaths.includes(sound.path)) {
    appStore.setRelinkActive(true)
    return
  }
  setActiveSound(sound)
}

function onPlaySoundId(e) {
  const id = e?.detail
  if (typeof id === 'string' && id) playSoundById(id)
}

function stopSoundById(soundId) {
  const sound = projectStore.configFile.files.find((f) => f.id === soundId)
  if (!sound || !sound.active) return
  const fileArrayIndex = projectStore.configFile.files.indexOf(sound)
  const overlapSounds = Settings.value.overlapSounds ?? false
  stopProgress(sound.path)
  loadingPaths.delete(sound.path)
  projectStore.setActiveSound({ soundindex: fileArrayIndex, status: false })
  invoke('play_sound', {
    soundPath: sound.path,
    deviceName: appSettings.outputSource,
    hostName: appSettings.outputHost || null,
    active: true,
    overlap: overlapSounds,
  }).catch((e) => console.error('Remote stop error', e))
}

function onStopSoundId(e) {
  const id = e?.detail
  if (typeof id === 'string' && id) stopSoundById(id)
}

function onHotkeyStopAll() {
  stopAllProgress()
  projectStore.ReturnStatusAll()
}

function onSoundClick(sound, e) {
  if (dragGuard) return
  activateSound(sound, e)
}

/**
 * The bar of multi-select takes room above the board, which would push the
 * sounds away from under the pointer in the middle of selecting. Scrolls by
 * as much as `change` moved `el`, unless that puts it behind the bar.
 */
async function holdInPlace(el, change) {
  const scroll = scrollRef.value
  if (!el || !scroll) return change()
  const top = el.getBoundingClientRect().top
  scroll.style.transition = 'none'
  // The browser's own correction would come on top.
  scroll.style.overflowAnchor = 'none'
  change()
  // Once for the bar, once more for its measured height.
  await nextTick()
  await nextTick()
  if (top >= (bulkBarRef.value?.getBoundingClientRect().bottom ?? 0)) {
    scroll.scrollBy({ top: el.getBoundingClientRect().top - top, behavior: 'instant' })
  }
  scroll.style.transition = ''
  requestAnimationFrame(() => { scroll.style.overflowAnchor = '' })
}

/**
 * What a click on a sound button does: select, relink or play. Shift and
 * Ctrl (Cmd on macOS) select at any time: Shift everything from the last
 * selected sound to this one, Ctrl this one alone.
 */
function activateSound(sound, e) {
  if (!appStore.multiSelectActive && (e?.shiftKey || e?.ctrlKey || e?.metaKey)) {
    const button = boardRef.value?.querySelector(`.Soundbtn[data-sound-path="${CSS.escape(sound.path)}"]`)
    holdInPlace(button, () => appStore.startSoundSelection(sound.path))
    return
  }
  if (appStore.multiSelectActive) {
    if (e?.shiftKey && appStore.selectionAnchorPath) {
      const paths = openDisplaySounds.value.map((s) => s.path)
      const a = paths.indexOf(appStore.selectionAnchorPath)
      const b = paths.indexOf(sound.path)
      if (a !== -1 && b !== -1) {
        const lo = Math.min(a, b)
        const hi = Math.max(a, b)
        appStore.selectSoundRange(paths.slice(lo, hi + 1))
        return
      }
    }
    appStore.toggleSoundSelection(sound.path)
    return
  }
  if (projectStore.missingPaths.includes(sound.path)) {
    appStore.setRelinkActive(true)
    return
  }
  setActiveSound(sound)
}

function isMarqueeIgnoreTarget(el) {
  if (!(el instanceof Element)) return true
  if (el.closest('.Soundbtn')) return true
  if (el.closest('.bulk-bar')) return true
  if (el.closest('button, input, select, a, textarea, label')) return true
  return false
}

function isSelectionChrome(el) {
  if (!(el instanceof Element)) return true
  if (el.closest('.Soundbtn')) return true
  if (el.closest('.bulk-bar')) return true
  if (el.closest('.color-group-picker')) return true
  // The colour picker of a colour field floats outside the bar it belongs to.
  if (el.closest('.color-field__panel')) return true
  // The context menu and the dialogs it opens change what is selected.
  if (el.closest('.context-menu, .context-menu__flyout, .context-menu__backdrop, dialog, [data-keeps-selection]')) return true
  return false
}

function rectsIntersect(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

function onBoardPointerDown(e) {
  if (!appStore.multiSelectActive) return
  if (e.button !== 0) return
  if (isMarqueeIgnoreTarget(e.target)) return
  const scroll = scrollRef.value
  if (!scroll) return
  marqueeStart = { x: e.clientX, y: e.clientY, pointerId: e.pointerId }
  try {
    scroll.setPointerCapture(e.pointerId)
  } catch { /* already captured */ }
  scroll.addEventListener('pointermove', onBoardPointerMove)
  scroll.addEventListener('pointerup', onBoardPointerUp)
  scroll.addEventListener('pointercancel', onBoardPointerUp)
}

function onBoardPointerMove(e) {
  if (!marqueeStart) return
  const dx = e.clientX - marqueeStart.x
  const dy = e.clientY - marqueeStart.y
  if (!marqueeRect.value && Math.hypot(dx, dy) < MARQUEE_THRESHOLD) return
  e.preventDefault()
  marqueeRect.value = {
    left: Math.min(marqueeStart.x, e.clientX),
    top: Math.min(marqueeStart.y, e.clientY),
    width: Math.abs(e.clientX - marqueeStart.x),
    height: Math.abs(e.clientY - marqueeStart.y),
  }
}

function onBoardPointerUp() {
  const rect = marqueeRect.value
  const started = marqueeStart
  cancelMarquee()
  if (!started) return
  if (!rect || (rect.width < MARQUEE_THRESHOLD && rect.height < MARQUEE_THRESHOLD)) {
    skipOutsideDeselect = true
    appStore.clearSoundSelection()
    return
  }
  const clientRect = {
    left: rect.left,
    top: rect.top,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
  }
  const root = scrollRef.value || boardRef.value
  if (!root) return
  const paths = []
  root.querySelectorAll('.Soundbtn[data-sound-path]').forEach((el) => {
    if (el.closest('[inert]')) return
    const b = el.getBoundingClientRect()
    if (rectsIntersect(clientRect, b)) {
      const path = el.getAttribute('data-sound-path')
      if (path) paths.push(path)
    }
  })
  if (paths.length) {
    skipOutsideDeselect = true
    appStore.selectSoundRange(paths)
  }
}

function onOutsidePointerUp(e) {
  // First: the click that cleared the selection may have ended multi-select with it.
  const skip = skipOutsideDeselect
  skipOutsideDeselect = false
  if (skip || !appStore.multiSelectActive) return
  if (e.button !== 0) return
  if (dragGuard) return
  if (isSelectionChrome(e.target)) return
  appStore.clearSoundSelection()
}

function endMarqueeListeners() {
  const scroll = scrollRef.value
  if (!scroll) return
  scroll.removeEventListener('pointermove', onBoardPointerMove)
  scroll.removeEventListener('pointerup', onBoardPointerUp)
  scroll.removeEventListener('pointercancel', onBoardPointerUp)
}

function cancelMarquee() {
  if (marqueeStart && scrollRef.value) {
    try {
      scrollRef.value.releasePointerCapture(marqueeStart.pointerId)
    } catch { /* not captured */ }
  }
  endMarqueeListeners()
  marqueeStart = null
  marqueeRect.value = null
}

function onBulkPreview(override) {
  const root = boardRef.value
  if (!root) return
  for (const path of appStore.selectedSoundPaths) {
    const el = root.querySelector(`[data-sound-path="${CSS.escape(path)}"]`)
    paintOverride(el, override, 'button')
  }
}

function onBulkOverride(override) {
  bulkOverride.value = override
  const paths = appStore.selectedSoundPaths
  if (paths.length) projectStore.setSoundColorMany(paths, serializeOverride(override))
}

function applyBulkTab() {
  const tab = bulkTab.value
  const paths = appStore.selectedSoundPaths
  if (tab && paths.length) projectStore.setSoundTabsMany(paths, tab)
  bulkTab.value = ''
}

function applyBulkDelete() {
  const paths = appStore.selectedSoundPaths
  if (!paths.length) return
  projectStore.removeSoundsMany(paths)
  appStore.clearSoundSelection()
}

async function setActiveSound(sound) {
  if (loadingPaths.has(sound.path)) return
  const fileArrayIndex = projectStore.configFile.files.indexOf(sound)
  const overlapSounds = Settings.value.overlapSounds ?? false
  const stopOnRetrigger = Settings.value.stopOnRetrigger ?? true

  if (!sound.active) {
    if (!overlapSounds) {
      projectStore.ReturnStatusAll()
      stopAllProgress()
    }
    projectStore.setActiveSound({ soundindex: fileArrayIndex, status: true })

    loadingPaths.add(sound.path)
    invoke('play_sound', {
      soundPath: sound.path,
      deviceName: appSettings.outputSource,
      hostName: appSettings.outputHost || null,
      active: false,
      overlap: overlapSounds,
      volume: sound.volume ?? 1,
      looping: sound.looping ?? false,
    })
      .then((duration) => {
        if (!sound.active) return
        // The backend's `playing_changed` carries the real position and may
        // already have arrived; this is only the first guess until it does.
        if (progressByPath.has(sound.path)) return
        const fromPlay = typeof duration === 'number' && duration > 0 ? duration : 0
        const dur = Math.max(fromPlay, rememberedDuration(sound))
        if (dur > 0) progressByPath.set(sound.path, newProgress(dur, Date.now(), !!sound.looping))
      })
      .catch((e) => {
        console.error('Sound playback error', e)
        stopProgress(sound.path)
        projectStore.setActiveSound({ soundindex: fileArrayIndex, status: false })
      })
      .finally(() => loadingPaths.delete(sound.path))
  } else {
    if (!stopOnRetrigger) return
    stopProgress(sound.path)
    loadingPaths.delete(sound.path)
    projectStore.setActiveSound({ soundindex: fileArrayIndex, status: false })
    invoke('play_sound', {
      soundPath: sound.path,
      deviceName: appSettings.outputSource,
      hostName: appSettings.outputHost || null,
      active: true,
      overlap: overlapSounds,
    }).catch((e) => console.error('Stop error', e))
  }
}
</script>
