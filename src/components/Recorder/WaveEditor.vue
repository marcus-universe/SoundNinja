<!--
  The waveform of the recording: ruler, wave, selection, playhead, and below
  it the whole recording in small with the visible part marked.

  It owns what is visible (zoom and place). The selection belongs to the
  editor around it, the playhead to the player.
-->
<template>
  <div class="wave">
    <div class="wave__ruler" aria-hidden="true">
      <span
        v-for="tick in ticks"
        :key="tick.time"
        class="wave__tick"
        :style="{ insetInlineStart: `${tick.at * 100}%` }"
      >{{ tick.label }}</span>
    </div>

    <div
      ref="stage"
      class="wave__stage"
      :class="{ 'is-panning': drag?.kind === 'pan', 'is-empty': !duration }"
      role="group"
      :aria-label="$t('recordEditor.waveform')"
      :aria-describedby="hintId"
      @pointerdown="onPress"
      @pointermove="onMove"
      @pointerup="onRelease"
      @pointercancel="onRelease"
      @auxclick.prevent
      @wheel.prevent="onWheel"
    >
      <canvas ref="canvas" class="wave__canvas" aria-hidden="true" />
      <div v-if="range" class="wave__selection" :style="rangeStyle">
        <span class="wave__handle wave__handle--start" data-grab="start" />
        <span class="wave__handle wave__handle--end" data-grab="end" />
      </div>
      <div v-if="duration && !recording" class="wave__playhead" :style="{ insetInlineStart: `${at(playhead)}%` }">
        <span class="wave__grip" data-grab="playhead" />
      </div>
      <p v-if="!duration" class="wave__empty">{{ $t('recordEditor.waveEmpty') }}</p>
    </div>

    <div class="wave__overview" :class="{ 'is-whole': whole }">
      <canvas ref="small" class="wave__canvas" aria-hidden="true" />
      <div v-if="duration" class="wave__window" :style="windowStyle" />
      <input
        class="wave__scroll"
        type="range"
        min="0"
        :max="Math.max(0, duration - view.span)"
        :step="view.span / 100"
        :value="view.start"
        :disabled="whole"
        :aria-label="$t('recordEditor.scroll')"
        :aria-valuetext="formatTime(view.start)"
        :style="{ '--thumb': `${thumbWidth}px` }"
        @input="onScroll"
      >
    </div>
    <p :id="hintId" class="wave__hint">{{ $t('recordEditor.waveHint') }}</p>
  </div>
</template>

<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import type { SessionPlayer } from '~/composables/useSessionPlayer'
import { PAGE_THEME_EVENT } from '~/utils/themeDom'
import {
  clampView, formatTime, isSharp, ordered, peakColumns, rulerTicks, viewOf, zoomView,
  type TimeRange, type WavePeaks, type WaveView,
} from '~/utils/waveView'

const props = defineProps<{
  /** Session whose audio is shown; null while there is none or one is being recorded. */
  sessionId: string | null
  /** Counts the edits. A new number means other audio under the same id. */
  revision: number
  duration: number
  recording: boolean
  /** `[min, max]` pairs of the take so far, while recording. */
  livePeaks: number[]
  /** Holds the playhead. Read here and not handed over as a value: it moves with every frame. */
  player: SessionPlayer
}>()

const selection = defineModel<TimeRange | null>('selection', { required: true })
const playhead = computed(() => props.player.playhead.value)

/** Parts of the small picture of the whole recording. */
const OVERVIEW_PARTS = 2048
/** Press and release within this many pixels are a click. */
const CLICK_PX = 4

const hintId = useId()
const stage = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const small = ref<HTMLCanvasElement | null>(null)
const width = ref(0)
const view = ref<WaveView>({ start: 0, span: 1 })

const whole = computed(() => view.value.span >= props.duration * 0.999)
const range = computed(() => selection.value)
const ticks = computed(() => (props.duration ? rulerTicks(view.value, Math.max(2, width.value / 90)) : []))

/** Place of a time in the visible part, in percent. */
function at(time: number): number {
  return ((time - view.value.start) / view.value.span) * 100
}

const rangeStyle = computed(() => {
  const r = range.value
  return r ? { insetInlineStart: `${at(r.start)}%`, inlineSize: `${at(r.end) - at(r.start)}%` } : undefined
})

const windowStyle = computed(() => ({
  insetInlineStart: `${(view.value.start / props.duration) * 100}%`,
  inlineSize: `${Math.min(1, view.value.span / props.duration) * 100}%`,
}))

// The native thumb is as wide as the visible part, so that it can be taken
// anywhere, and never too narrow to hit.
const thumbWidth = computed(() => Math.max(24, Math.min(1, view.value.span / (props.duration || 1)) * width.value))

// ── What is drawn ─────────────────────────────────────────────────────────

const overview = shallowRef<WavePeaks>({ start: 0, end: 0, data: [] })
/** Peaks around the visible part, fine enough for it. */
const detail = shallowRef<WavePeaks | null>(null)

async function loadPeaks(start: number, end: number, buckets: number): Promise<WavePeaks> {
  const data = await invoke<number[]>('get_waveform_peaks', {
    sessionId: props.sessionId, buckets, startSec: start, endSec: end,
  })
  return { start, end, data }
}

/** Counts the audio on show; an answer for audio that is gone is dropped. */
let audioSeq = 0
async function loadOverview() {
  const seq = ++audioSeq
  detail.value = null
  if (!props.sessionId) {
    overview.value = { start: 0, end: 0, data: [] }
    return
  }
  const peaks = await loadPeaks(0, props.duration, OVERVIEW_PARTS).catch((e) => {
    console.error('Failed to read the waveform', e)
    return null
  })
  if (peaks && seq === audioSeq) overview.value = peaks
  wantDetail()
}

function columns(): number {
  return Math.max(1, Math.round(width.value * (window.devicePixelRatio || 1)))
}

let detailTimer: ReturnType<typeof setTimeout> | undefined
/** Fetches finer peaks once zooming and scrolling pause. Until then the coarse ones are on show. */
function wantDetail() {
  clearTimeout(detailTimer)
  if (!props.sessionId || props.recording) return
  const best = detail.value ?? overview.value
  if (isSharp(best, view.value, columns(), props.duration) || isSharp(overview.value, view.value, columns(), props.duration)) return
  detailTimer = setTimeout(async () => {
    const seq = audioSeq
    const { start, span } = view.value
    // One width more on each side, to scroll into.
    const from = Math.max(0, start - span)
    const to = Math.min(props.duration, start + 2 * span)
    const peaks = await loadPeaks(from, to, Math.ceil((columns() * (to - from)) / span)).catch(() => null)
    if (peaks && seq === audioSeq) detail.value = peaks
  }, 90)
}

/** What fits the view best of what is there. */
const shownPeaks = computed<WavePeaks>(() => {
  if (props.recording) return { start: 0, end: props.duration, data: props.livePeaks }
  const fine = detail.value
  const end = Math.min(props.duration, view.value.start + view.value.span)
  return fine && fine.start <= view.value.start + 1e-6 && fine.end >= end - 1e-6 ? fine : overview.value
})

let frame = 0
function redraw() {
  if (!frame) frame = requestAnimationFrame(paint)
}

function paint() {
  frame = 0
  if (canvas.value) paintWave(canvas.value, shownPeaks.value, view.value)
  if (small.value) {
    const peaks = props.recording ? shownPeaks.value : overview.value
    paintWave(small.value, peaks, { start: 0, span: props.duration || 1 })
  }
}

function paintWave(el: HTMLCanvasElement, peaks: WavePeaks, shown: WaveView) {
  const dpr = window.devicePixelRatio || 1
  const w = Math.max(1, Math.round(el.clientWidth * dpr))
  const h = Math.max(1, Math.round(el.clientHeight * dpr))
  // Setting the size clears the canvas and its memory, so only when it changed.
  if (el.width !== w) el.width = w
  if (el.height !== h) el.height = h
  const ctx = el.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, w, h)
  if (!peaks.data.length) return
  // The color comes from the style sheet and with it from the theme.
  ctx.fillStyle = getComputedStyle(el).color
  const middle = h / 2
  const reach = middle * 0.94
  const line = Math.max(1, Math.round(dpr))
  ctx.fillRect(0, Math.round(middle - line / 2), w, line)
  const cols = peakColumns(peaks, shown, w)
  ctx.beginPath()
  for (let x = 0; x < w; x++) {
    const top = middle - cols[x * 2 + 1]! * reach
    const bottom = middle - cols[x * 2]! * reach
    ctx.rect(x, top, 1, Math.max(line, bottom - top))
  }
  ctx.fill()
}

watch([shownPeaks, overview, view, width], redraw)
watch([view, width], wantDetail)
watch(() => [props.sessionId, props.revision] as const, ([id], [before]) => {
  // Another recording starts as a whole; an edit leaves the view where it is.
  view.value = clampView(id === before ? view.value : { start: 0, span: Infinity }, props.duration)
  void loadOverview()
}, { flush: 'post' })
watch(() => props.duration, (duration, before) => {
  const showsAll = props.recording || view.value.span >= before * 0.999
  view.value = clampView(showsAll ? { start: 0, span: Infinity } : view.value, duration)
})

// While it plays, the view turns a page when the playhead leaves it.
watch(playhead, (time) => {
  const { start, span } = view.value
  if (props.player.playing.value && !drag.value && (time < start || time > start + span)) {
    view.value = clampView({ start: time - span * 0.1, span }, props.duration)
  }
})

// ── Zoom ──────────────────────────────────────────────────────────────────

function zoomBy(factor: number, anchor?: number) {
  if (!props.duration) return
  const { start, span } = view.value
  const inView = playhead.value >= start && playhead.value <= start + span
  view.value = zoomView(view.value, factor, anchor ?? (inView ? playhead.value : start + span / 2), props.duration)
}

function showAll() {
  view.value = clampView({ start: 0, span: Infinity }, props.duration)
}

function showSelection() {
  if (range.value) view.value = viewOf(range.value, props.duration)
}

function scrollTo(start: number) {
  view.value = clampView({ start, span: view.value.span }, props.duration)
}

/** Moves the playhead by `count` hundredths of what is visible, and the view along with it. */
function step(count: number) {
  if (!props.sessionId) return
  const { start, span } = view.value
  const time = Math.min(Math.max(0, playhead.value + (count * span) / 100), props.duration)
  void props.player.seek(time)
  if (time < start || time > start + span) scrollTo(time - span / 2)
}

function onScroll(e: Event) {
  scrollTo(Number((e.target as HTMLInputElement).value))
}

function onWheel(e: WheelEvent) {
  if (!props.duration || props.recording) return
  const unit = e.deltaMode === 0 ? 1 : 40
  const sideways = e.shiftKey ? e.deltaY || e.deltaX : Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0
  if (sideways) scrollTo(view.value.start + ((sideways * unit) / width.value) * view.value.span)
  else zoomBy(Math.exp(-e.deltaY * unit * 0.0015), timeAt(e))
}

// ── Pointer ───────────────────────────────────────────────────────────────

interface Drag {
  kind: 'select' | 'start' | 'end' | 'playhead' | 'pan'
  x: number
  moved: boolean
  /** The end of the selection that stays, or the start of the view. */
  from: number
}
const drag = ref<Drag | null>(null)

/** The time under the pointer, inside the recording. */
function timeAt(e: MouseEvent): number {
  const box = stage.value!.getBoundingClientRect()
  const time = view.value.start + ((e.clientX - box.left) / box.width) * view.value.span
  return Math.min(Math.max(0, time), props.duration)
}

function onPress(e: PointerEvent) {
  if (!props.sessionId || props.recording || !props.duration || drag.value) return
  const grab = (e.target as HTMLElement).dataset.grab as 'start' | 'end' | 'playhead' | undefined
  const common = { x: e.clientX, moved: false }
  if (e.button === 1) drag.value = { kind: 'pan', from: view.value.start, ...common }
  else if (e.button !== 0) return
  else if (grab === 'playhead') {
    void props.player.pause()
    drag.value = { kind: 'playhead', from: 0, ...common }
  } else if (grab && range.value) {
    drag.value = { kind: grab, from: grab === 'start' ? range.value.end : range.value.start, ...common }
  } else {
    drag.value = { kind: 'select', from: timeAt(e), ...common }
  }
  e.preventDefault()
  stage.value!.setPointerCapture(e.pointerId)
}

function onMove(e: PointerEvent) {
  const d = drag.value
  if (!d) return
  if (Math.abs(e.clientX - d.x) > CLICK_PX) d.moved = true
  if (!d.moved) return
  if (d.kind === 'pan') {
    scrollTo(d.from - ((e.clientX - d.x) / width.value) * view.value.span)
    return
  }
  scrollAtEdge(e)
  if (d.kind === 'playhead') void props.player.seek(timeAt(e))
  else selection.value = ordered(d.from, timeAt(e))
}

/** Dragging past an edge takes the view along. */
function scrollAtEdge(e: PointerEvent) {
  const box = stage.value!.getBoundingClientRect()
  const past = Math.min(0, e.clientX - box.left) + Math.max(0, e.clientX - box.right)
  if (past) scrollTo(view.value.start + (past / box.width) * view.value.span * 0.25)
}

function onRelease(e: PointerEvent) {
  const d = drag.value
  drag.value = null
  if (!d || e.type === 'pointercancel' || d.kind === 'pan' || d.kind === 'playhead') return
  if (d.moved) {
    // What was selected is what one wants to hear next.
    if (range.value && props.player.state.value === 'stopped') void props.player.seek(range.value.start)
  } else if (d.kind === 'select') {
    // A click without a drag moves the playhead and lets go of the selection.
    selection.value = null
    void props.player.seek(timeAt(e))
  }
}

// ── Size and theme ────────────────────────────────────────────────────────

let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(() => {
    width.value = stage.value?.clientWidth ?? 0
    redraw()
  })
  observer.observe(stage.value!)
  observer.observe(small.value!)
  window.addEventListener(PAGE_THEME_EVENT, redraw)
  view.value = clampView({ start: 0, span: Infinity }, props.duration)
  void loadOverview()
})
onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener(PAGE_THEME_EVENT, redraw)
  cancelAnimationFrame(frame)
  clearTimeout(detailTimer)
})

defineExpose({ zoomBy, showAll, showSelection, step, whole })
</script>
