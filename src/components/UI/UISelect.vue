<template>
  <!-- The system's own list where it works well; see `custom` below. -->
  <select
    v-if="!custom"
    :id="ownId"
    class="settings-select"
    :class="selectClass"
    :value="modelValue"
    :title="title"
    :aria-label="ariaLabel || undefined"
    :aria-labelledby="rowLabelledBy(false)"
    :aria-describedby="rowDescribedBy"
    :disabled="disabled"
    @change="onNative"
  >
    <template v-for="(row, index) in nativeRows" :key="index">
      <optgroup v-if="row.kind === 'group'" :label="row.label">
        <option v-for="opt in row.options" :key="opt.value + opt.label" :value="opt.value">{{ opt.label }}</option>
      </optgroup>
      <option v-else :value="row.option.value">{{ row.option.label }}</option>
    </template>
  </select>

  <div
    v-else
    ref="rootEl"
    class="ui-select"
    :class="[selectClass, { 'ui-select--up': up }]"
    :data-owns-keys="open || undefined"
    @focusout="onFocusOut"
  >
    <button
      :id="ownId"
      ref="triggerEl"
      type="button"
      class="ui-select__trigger"
      :title="title"
      :aria-label="ariaLabel || undefined"
      :aria-labelledby="rowLabelledBy(true)"
      :aria-describedby="rowDescribedBy"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-controls="open ? listId : undefined"
      :aria-activedescendant="open && !searchable ? activeId : undefined"
      :disabled="disabled"
      @click="toggle"
      @keydown="onTriggerKey"
    >
      <span :style="fontOf(modelValue)">{{ currentLabel }}</span>
      <span class="ui-select__arrow" aria-hidden="true">▾</span>
    </button>
    <!-- The focus stays on the button, or in the search field, while the
         arrow keys move the highlight; pressing on the list must not take it. -->
    <div v-if="open" ref="popupEl" class="ui-select__popup" @pointerdown.prevent>
      <div v-if="searchable" class="ui-select__search">
        <input
          ref="searchEl"
          v-model="query"
          type="text"
          class="ui-select__search-input"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          :aria-controls="listId"
          :aria-activedescendant="activeId"
          :aria-label="searchLabel || ariaLabel || undefined"
          :placeholder="searchLabel"
          autocomplete="off"
          spellcheck="false"
          @keydown="onListKey"
          @pointerdown.stop
        >
      </div>
      <div :id="listId" ref="listEl" class="ui-select__list" role="listbox" :aria-label="ariaLabel || undefined">
        <template v-for="row in shownRows" :key="row.key">
          <div v-if="row.kind === 'group'" role="group" :aria-labelledby="row.id">
            <div :id="row.id" class="ui-select__sep">{{ row.label }}</div>
            <div
              v-for="item in row.items"
              :id="optionId(item.at)"
              :key="item.key"
              class="ui-select__option"
              :class="{ active: item.option.value === modelValue, 'is-key': item.at === highlight }"
              :style="fontOf(item.option.value)"
              role="option"
              :aria-selected="item.option.value === modelValue"
              @pointermove="highlight = item.at"
              @click="pick(item.option.value)"
            >{{ item.option.label }}</div>
          </div>
          <div
            v-else
            :id="optionId(row.item.at)"
            class="ui-select__option"
            :class="{ active: row.item.option.value === modelValue, 'is-key': row.item.at === highlight }"
            :style="fontOf(row.item.option.value)"
            role="option"
            :aria-selected="row.item.option.value === modelValue"
            @pointermove="highlight = row.item.at"
            @click="pick(row.item.option.value)"
          >{{ row.item.option.label }}</div>
        </template>
        <div v-if="!shown.length" class="ui-select__empty">{{ emptyText }}</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * One choice out of a list.
 *
 * On Windows and macOS this is the system's `<select>`, which every input
 * method already knows. Two cases get a list of the app's own: Linux, where
 * WebKitGTK opens the system list as a separate window that gamescope (Steam
 * Deck, Steam Frame) does not show, and a list with a search field, which the
 * system list cannot have. That list is a listbox in the ARIA sense: the focus
 * stays on the button (or in the search field), the arrow keys move the
 * highlight, Enter or a click chooses, Escape closes without a change.
 */
import { ensureOs, osName } from '~/utils/osName'
import { typeahead } from '~/utils/menuNav'

export type UISelectOption = {
  value: string
  label: string
  /** Options with the same group are listed together under that heading. */
  group?: string
}

const props = withDefaults(defineProps<{
  modelValue: string
  options: UISelectOption[]
  ariaLabel?: string
  title?: string
  inputId?: string
  selectClass?: string | string[]
  disabled?: boolean
  /** Puts a search field above the list. */
  searchable?: boolean
  /** Placeholder and name of the search field. */
  searchLabel?: string
  /** Shown in the list when the search finds nothing. */
  emptyText?: string
  /** Draws every option, and the chosen one, in the font it names. */
  previewFont?: boolean
}>(), {
  ariaLabel: '',
  title: '',
  inputId: undefined,
  selectClass: undefined,
  disabled: false,
  searchable: false,
  searchLabel: '',
  emptyText: '—',
  previewFont: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

ensureOs()

// Inside a SettingRow the row's text names the list, unless it has a name
// of its own. The button version adds itself, so that the chosen value is
// read out after the name.
const rowLabel = useSettingRowLabel()
const fallbackId = useId()
const ownId = computed(() => props.inputId ?? fallbackId)
function rowLabelledBy(withValue: boolean): string | undefined {
  if (!rowLabel || props.ariaLabel) return undefined
  return withValue ? `${rowLabel.labelId} ${ownId.value}` : rowLabel.labelId
}
const rowDescribedBy = computed(() => rowLabel?.describedBy.value)

const custom = computed(() => props.searchable || osName.value === 'linux')

/** A run of options with the same group, or one option without a group. */
type Row<T> = { kind: 'group'; label: string; items: T[] } | { kind: 'option'; item: T }

function groupRows<T>(items: T[], groupOf: (item: T) => string | undefined): Row<T>[] {
  const rows: Row<T>[] = []
  let open: { kind: 'group'; label: string; items: T[] } | null = null
  for (const item of items) {
    const group = groupOf(item)
    if (!group) {
      open = null
      rows.push({ kind: 'option', item })
      continue
    }
    if (!open || open.label !== group) {
      open = { kind: 'group', label: group, items: [] }
      rows.push(open)
    }
    open.items.push(item)
  }
  return rows
}

const nativeRows = computed(() =>
  groupRows(props.options, (opt) => opt.group).map((row) =>
    row.kind === 'group'
      ? { kind: 'group' as const, label: row.label, options: row.items }
      : { kind: 'option' as const, option: row.item },
  ),
)

const currentLabel = computed(() => {
  const hit = props.options.find((opt) => opt.value === props.modelValue)
  return hit?.label || props.modelValue || ''
})

function fontOf(value: string) {
  return props.previewFont && value ? { fontFamily: value } : undefined
}

// ── The app's own list ────────────────────────────────────────────────────

const uid = useId()
const listId = `${uid}-list`

const rootEl = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLButtonElement | null>(null)
const popupEl = ref<HTMLElement | null>(null)
const listEl = ref<HTMLElement | null>(null)
const searchEl = ref<HTMLInputElement | null>(null)

const open = ref(false)
/** Opens above the button when there is no room below it. */
const up = ref(false)
const query = ref('')
/** Position in `shown` of the highlighted option, -1 for none. */
const highlight = ref(-1)

/** The options the search lets through, in list order. */
const shown = computed(() => {
  const q = query.value.trim().toLocaleLowerCase()
  if (!q) return props.options
  return props.options.filter((opt) => opt.label.toLocaleLowerCase().includes(q))
})

const shownRows = computed(() => {
  const items = shown.value.map((option, at) => ({ option, at, key: `${at}:${option.value}` }))
  return groupRows(items, (item) => item.option.group).map((row, index) =>
    row.kind === 'group'
      ? { ...row, key: `g${index}`, id: `${uid}-g${index}` }
      : { ...row, key: row.item.key },
  )
})

function optionId(at: number): string {
  return `${uid}-o${at}`
}

const activeId = computed(() => (highlight.value >= 0 && highlight.value < shown.value.length ? optionId(highlight.value) : undefined))

/** Highlights the chosen option, or the first one when it is not in the list. */
function highlightChosen() {
  const at = shown.value.findIndex((opt) => opt.value === props.modelValue)
  highlight.value = at >= 0 ? at : shown.value.length ? 0 : -1
}

async function openList(typed = '', stamp = 0) {
  if (props.disabled || open.value) return
  query.value = props.searchable ? typed : ''
  open.value = true
  up.value = false
  highlightChosen()
  if (!props.searchable && typed) {
    typedAt = -Infinity
    moveByLetters(typed, stamp)
  }
  await nextTick()
  place()
  if (props.searchable) searchEl.value?.focus({ preventScroll: true })
  revealHighlight()
}

/** Closes the list. With `refocus` the button gets the focus back from the search field. */
function close(refocus = false) {
  if (!open.value) return
  open.value = false
  query.value = ''
  if (refocus) triggerEl.value?.focus({ preventScroll: true })
}

function toggle() {
  if (open.value) close(true)
  else void openList()
}

function pick(value: string) {
  close(true)
  if (value !== props.modelValue) emit('update:modelValue', value)
}

function onNative(event: Event) {
  const el = event.target as HTMLSelectElement
  emit('update:modelValue', el.value)
  // The list shows its value, not the last pick: when the parent keeps the
  // value (an action list such as "Move to tab…"), it goes back to it.
  nextTick(() => {
    if (el.value !== String(props.modelValue)) el.value = String(props.modelValue)
  })
}

/** Opens upwards when the list would leave the window below and there is more room above. */
function place() {
  const trigger = triggerEl.value
  const popup = popupEl.value
  if (!trigger || !popup) return
  const box = trigger.getBoundingClientRect()
  const below = window.innerHeight - box.bottom
  up.value = popup.offsetHeight > below - 8 && box.top > below
}

function revealHighlight() {
  nextTick(() => {
    const id = activeId.value
    if (!id) return
    listEl.value?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ block: 'nearest' })
  })
}

watch(highlight, revealHighlight)

// A new search starts at the top of what it found.
watch(query, () => {
  highlight.value = shown.value.length ? 0 : -1
})

let typed = ''
let typedAt = 0

function moveByLetters(letters: string, timeStamp: number) {
  typed = timeStamp - typedAt > 600 ? letters : typed + letters
  typedAt = timeStamp
  const at = typeahead(shown.value.map((opt) => opt.label), highlight.value, typed)
  if (at >= 0) highlight.value = at
}

/** Keys on the button while the list is closed: they open it. */
function onTriggerKey(e: KeyboardEvent) {
  if (open.value) {
    onListKey(e)
    return
  }
  if (e.ctrlKey || e.metaKey) return
  const letter = e.key.length === 1 && e.key !== ' ' && !e.altKey
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || letter) {
    e.preventDefault()
    void openList(letter ? e.key : '', e.timeStamp)
  }
  // Enter and Space click the button, which opens the list.
}

/** Keys while the list is open, on the button or in the search field. */
function onListKey(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey) return
  const last = shown.value.length - 1
  const inSearch = e.target === searchEl.value
  let to = -2
  switch (e.key) {
    case 'ArrowDown':
      if (e.altKey) return
      to = Math.min(last, highlight.value + 1)
      break
    case 'ArrowUp':
      if (e.altKey) {
        close(true)
        break
      }
      to = Math.max(0, highlight.value - 1)
      break
    case 'PageDown':
      to = Math.min(last, highlight.value + 10)
      break
    case 'PageUp':
      to = Math.max(0, highlight.value - 10)
      break
    case 'Home':
    case 'End':
      // In the search field they move the caret.
      if (inSearch) return
      to = e.key === 'Home' ? 0 : last
      break
    case 'Enter':
      if (highlight.value >= 0) pick(shown.value[highlight.value]!.value)
      else close(true)
      break
    case ' ':
      if (inSearch) return
      if (highlight.value >= 0) pick(shown.value[highlight.value]!.value)
      break
    case 'Escape':
      // Closes the list only; the dialog it sits in stays open.
      close(true)
      break
    case 'Tab':
      // Moves on without choosing, like leaving the system's list.
      close()
      return
    default:
      if (inSearch || e.altKey || e.key.length !== 1) return
      moveByLetters(e.key, e.timeStamp)
  }
  e.preventDefault()
  e.stopPropagation()
  if (to >= 0) highlight.value = to
}

function onFocusOut(e: FocusEvent) {
  const next = e.relatedTarget
  if (next instanceof Node && rootEl.value?.contains(next)) return
  close()
}

// A press anywhere else closes the list. A press on the list itself does not
// move the focus (see the template), so it does not count as leaving.
function onDocPointerDown(event: PointerEvent) {
  const root = rootEl.value
  if (root && event.target instanceof Node && !root.contains(event.target)) close()
}

watch(open, (isOpen) => {
  if (isOpen) document.addEventListener('pointerdown', onDocPointerDown, true)
  else document.removeEventListener('pointerdown', onDocPointerDown, true)
})

// The options can change while the list is open (devices come and go).
watch(shown, () => {
  if (open.value && highlight.value > shown.value.length - 1) highlight.value = shown.value.length - 1
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown, true)
})
</script>
