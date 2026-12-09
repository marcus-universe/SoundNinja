<template>
  <button
    ref="triggerEl"
    type="button"
    class="color-field"
    :class="fieldClass"
    :aria-label="label"
    aria-haspopup="dialog"
    :aria-expanded="open"
    :disabled="disabled"
    :style="{ '--color-field-value': shown }"
    @click="toggle"
  >
    <span class="color-field__swatch" aria-hidden="true" />
  </button>
  <Teleport :to="overlayHost()">
    <div
      v-if="open"
      ref="panelEl"
      class="color-field__panel"
      role="dialog"
      :aria-label="label"
      data-owns-keys
      :style="panelStyle"
      @keydown="onPanelKey"
      @focusout="onFocusOut"
    >
      <!-- Saturation from left to right, brightness from bottom to top. -->
      <div
        ref="areaEl"
        class="color-field__area"
        role="slider"
        tabindex="0"
        :aria-label="t('colorPicker.area')"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="Math.round(hsv.s * 100)"
        :aria-valuetext="areaText"
        :style="{ '--color-field-hue': `hsl(${hsv.h} 100% 50%)` }"
        @pointerdown="onAreaDown"
        @pointermove="onAreaMove"
        @pointerup="onAreaUp"
        @pointercancel="onAreaUp"
        @keydown="onAreaKey"
      >
        <span
          class="color-field__thumb"
          :style="{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: shown }"
          aria-hidden="true"
        />
      </div>
      <HueSlider
        :model-value="Math.round(hsv.h)"
        :aria-label="t('contextMenu.colorHue')"
        @update:model-value="onHue"
        @drag-end="commit"
      />
      <div class="color-field__row">
        <span class="color-field__preview" :style="{ background: shown }" aria-hidden="true" />
        <input
          class="color-field__hex"
          type="text"
          :value="hexText"
          :aria-label="t('colorPicker.hex')"
          maxlength="7"
          spellcheck="false"
          autocomplete="off"
          @input="onHexInput"
          @change="onHexChange"
        />
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
/**
 * A colour field: a swatch that opens the app's own colour picker.
 *
 * It stands in for `<input type="color">`, whose system dialog does not show
 * under gamescope (Steam Deck, Steam Frame) and cannot be used with a
 * controller. The picker works with the mouse, touch, pen and keyboard:
 * arrow keys move in the square (Shift for bigger steps), the hue slider and
 * the hex field take the rest. Escape closes it and gives the focus back to
 * the swatch; so does a press anywhere else.
 *
 * Like the native field it speaks `#rrggbb`: `update:modelValue` while the
 * colour changes, `change` once a change is done (a drag ends, a key, the hex
 * field confirmed).
 */
import { overlayHost } from '~/utils/overlayHost'
import { hexToHsv, hsvToHex, normalizeHex, type Hsv } from '~/utils/hsv'

const props = withDefaults(defineProps<{
  modelValue: string
  /** Name of the field, for screen readers and the picker's title. */
  label: string
  fieldClass?: string | string[]
  disabled?: boolean
}>(), {
  fieldClass: undefined,
  disabled: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  change: [value: string]
}>()

const { t } = useI18n()

const triggerEl = ref<HTMLButtonElement | null>(null)
const panelEl = ref<HTMLElement | null>(null)
const areaEl = ref<HTMLElement | null>(null)

const open = ref(false)
const panelStyle = ref<Record<string, string>>({})
const hsv = ref<Hsv>({ h: 0, s: 0, v: 0 })
/** The hex field while someone types in it; it is not overwritten then. */
const typing = ref<string | null>(null)

const shown = computed(() => normalizeHex(props.modelValue) ?? '#000000')
const hexText = computed(() => typing.value ?? hsvToHex(hsv.value))

const areaText = computed(() =>
  `${t('colorPicker.saturation')} ${Math.round(hsv.value.s * 100)} %, ${t('colorPicker.brightness')} ${Math.round(hsv.value.v * 100)} %`,
)

/** Takes the value from outside, keeping the hue when the colour is a grey that has none. */
function syncFromValue() {
  const next = hexToHsv(shown.value)
  if (!next) return
  if (hsvToHex(next) === hsvToHex(hsv.value)) return
  if (next.s === 0 || next.v === 0) next.h = hsv.value.h
  hsv.value = next
}

watch(shown, syncFromValue)

let lastSent = ''

function send(next: Hsv) {
  hsv.value = next
  const hex = hsvToHex(next)
  if (hex === lastSent) return
  lastSent = hex
  emit('update:modelValue', hex)
}

function commit() {
  emit('change', hsvToHex(hsv.value))
}

// ── open and close ──

function place() {
  const trigger = triggerEl.value
  const panel = panelEl.value
  if (!trigger || !panel) return
  const a = trigger.getBoundingClientRect()
  const w = panel.offsetWidth
  const h = panel.offsetHeight
  const gap = 6
  const edge = 8
  let top = a.bottom + gap
  if (top + h > window.innerHeight - edge && a.top - gap - h >= edge) top = a.top - gap - h
  top = Math.max(edge, Math.min(top, window.innerHeight - h - edge))
  const left = Math.max(edge, Math.min(a.left, window.innerWidth - w - edge))
  panelStyle.value = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` }
}

async function show() {
  if (props.disabled || open.value) return
  hsv.value = hexToHsv(shown.value) ?? { h: 0, s: 0, v: 0 }
  lastSent = hsvToHex(hsv.value)
  typing.value = null
  open.value = true
  await nextTick()
  place()
  areaEl.value?.focus({ preventScroll: true })
}

function close(refocus: boolean) {
  if (!open.value) return
  open.value = false
  typing.value = null
  if (refocus) triggerEl.value?.focus({ preventScroll: true })
}

function toggle() {
  if (open.value) close(true)
  else void show()
}

function onPanelKey(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  // Closes the picker only; the dialog it was opened from stays.
  e.preventDefault()
  e.stopPropagation()
  close(true)
}

function onFocusOut(e: FocusEvent) {
  const next = e.relatedTarget
  if (next instanceof Node && (panelEl.value?.contains(next) || triggerEl.value?.contains(next))) return
  // Focus moving to nowhere (a click on empty space) is handled by the pointer listener.
  if (next) close(false)
}

function onOutsidePointer(e: PointerEvent) {
  const target = e.target
  if (!(target instanceof Node)) return
  if (panelEl.value?.contains(target) || triggerEl.value?.contains(target)) return
  close(false)
}

watch(open, (isOpen) => {
  if (isOpen) {
    window.addEventListener('pointerdown', onOutsidePointer, true)
    window.addEventListener('resize', place)
  } else {
    window.removeEventListener('pointerdown', onOutsidePointer, true)
    window.removeEventListener('resize', place)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onOutsidePointer, true)
  window.removeEventListener('resize', place)
})

// ── the square ──

let dragging = false

function pickAt(e: PointerEvent) {
  const area = areaEl.value
  if (!area) return
  const r = area.getBoundingClientRect()
  const s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
  const v = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
  send({ h: hsv.value.h, s, v })
}

function onAreaDown(e: PointerEvent) {
  if (e.button !== 0) return
  dragging = true
  areaEl.value?.setPointerCapture(e.pointerId)
  areaEl.value?.focus({ preventScroll: true })
  pickAt(e)
  e.preventDefault()
}

function onAreaMove(e: PointerEvent) {
  if (dragging) pickAt(e)
}

function onAreaUp(e: PointerEvent) {
  if (!dragging) return
  dragging = false
  areaEl.value?.releasePointerCapture(e.pointerId)
  commit()
}

function onAreaKey(e: KeyboardEvent) {
  const step = e.shiftKey ? 0.1 : 0.01
  let { s, v } = hsv.value
  switch (e.key) {
    case 'ArrowLeft': s -= step; break
    case 'ArrowRight': s += step; break
    case 'ArrowUp': v += step; break
    case 'ArrowDown': v -= step; break
    case 'PageUp': v += 0.1; break
    case 'PageDown': v -= 0.1; break
    case 'Home': s = 0; break
    case 'End': s = 1; break
    default: return
  }
  e.preventDefault()
  e.stopPropagation()
  send({ h: hsv.value.h, s: Math.min(1, Math.max(0, s)), v: Math.min(1, Math.max(0, v)) })
  commit()
}

// ── hue and hex ──

function onHue(h: number) {
  send({ ...hsv.value, h })
}

function onHexInput(e: Event) {
  const text = (e.target as HTMLInputElement).value
  typing.value = text
  const hex = normalizeHex(text)
  if (!hex) return
  const next = hexToHsv(hex)!
  if (next.s === 0 || next.v === 0) next.h = hsv.value.h
  send(next)
}

function onHexChange() {
  typing.value = null
  commit()
}
</script>
