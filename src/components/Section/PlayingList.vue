<template>
  <div
    class="playing-list"
    :class="{
      'playing-list--large': playerLarge,
      'playing-list--window': windowMode,
    }"
    @click.stop
  >
    <div v-if="items.length === 0" class="playing-list__empty">
      {{ $t('player.playlistEmpty') }}
    </div>
    <div v-for="item in items" :key="item.path" class="playing-list__row">
      <div class="playing-list__head">
        <span class="playing-list__name">{{ displayName(item.path) }}</span>
        <span class="playing-list__state">
          {{ item.paused ? $t('player.paused') : $t('player.playing') }}
        </span>
        <div class="playing-list__actions">
          <QuickInfo :text="item.paused ? $t('player.play') : $t('player.pause')">
            <button class="playing-list__btn" type="button" @click="toggleOne(item)">
              <Icons :icon="item.paused ? 'play' : 'pause'" />
            </button>
          </QuickInfo>
          <QuickInfo :text="$t('player.stop')">
            <button class="playing-list__btn" type="button" @click="stopOne(item.path)">
              <Icons icon="stop" />
            </button>
          </QuickInfo>
        </div>
      </div>

      <div class="playing-list__wave-row">
        <canvas
          :ref="(el) => setCanvasRef(item.path, el)"
          class="playing-list__canvas"
          @pointerdown="(e) => onWavePointerDown(item, e)"
          @pointermove="(e) => onWavePointerMove(item, e)"
          @pointerup="(e) => onWavePointerUp(item, e)"
          @pointercancel="(e) => onWavePointerUp(item, e)"
          @pointerleave="() => onWavePointerLeave(item.path)"
        />
        <QuickInfo :text="item.looping ? $t('player.loopOn') : $t('player.loopOff')">
          <button
            class="playing-list__btn"
            type="button"
            :class="{ 'playing-list__btn--active': !!item.looping }"
            @click="toggleLoop(item)"
          >
            <Icons icon="loop" />
          </button>
        </QuickInfo>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { PeakLayer, blitPeaks, drawPlayhead, startThrottledClock } from '~/utils/waveformDraw'
import { fetchWaveform } from '~/utils/waveform'
import { audioFileStem } from '~/utils/importReview'

export interface PlayingInfo {
  path: string
  paused: boolean
  positionSecs?: number
  looping?: boolean
  durationSecs?: number
}

const props = withDefaults(defineProps<{
  items: PlayingInfo[]
  windowMode?: boolean
}>(), {
  windowMode: false,
})

const emit = defineEmits<{
  changed: []
}>()

const projectStore = useProjectStore()
const playerLarge = computed(() => projectStore.configFile?.settings?.playerLarge === true)

const peaksByPath = reactive(new Map<string, number[]>())
const durationByPath = reactive(new Map<string, number>())
const playheadByPath = reactive(new Map<string, number>())
/** Hover preview seek position per path. */
const hoverByPath = reactive(new Map<string, number>())
const canvasByPath = new Map<string, HTMLCanvasElement>()

const scrubPath = ref<string | null>(null)
const seekInFlight = ref<string | null>(null)

let waveClock: { stop: () => void } | null = null
/** Coalesce scrub pointermove redraws to one paint per animation frame. */
let scrubDrawRaf: number | null = null
let scrubDrawPath: string | null = null
const anchorByPath = new Map<string, { originMs: number; elapsedMs: number; paused: boolean }>()
const peakLayerByPath = new Map<string, PeakLayer>()

function scheduleScrubDraw(path: string) {
  scrubDrawPath = path
  if (scrubDrawRaf != null) return
  scrubDrawRaf = requestAnimationFrame(() => {
    scrubDrawRaf = null
    const p = scrubDrawPath
    scrubDrawPath = null
    if (p) drawWave(p)
  })
}

function displayName(path: string) {
  return audioFileStem(path)
}

function setCanvasRef(path: string, el: unknown) {
  if (el instanceof HTMLCanvasElement) {
    canvasByPath.set(path, el)
    drawWave(path)
  } else {
    canvasByPath.delete(path)
  }
}

/** Paths whose waveform is still partial (file decoding) and gets asked for again. */
const waveRetry = new Map<string, ReturnType<typeof setTimeout>>()

async function ensureWaveform(path: string, force = false) {
  if (!force && peaksByPath.has(path) && durationByPath.has(path)) return
  const fromSnap = props.items.find((i) => i.path === path)?.durationSecs
  if (!durationByPath.has(path)) durationByPath.set(path, fromSnap && fromSnap > 0 ? fromSnap : 0)
  let pumping = false
  try {
    const buckets = playerLarge.value ? 160 : 100
    const res = await fetchWaveform(path, buckets)
    peaksByPath.set(path, res.peaks)
    pumping = res.pumping
    if (res.durationSecs > 0 && (!pumping || res.durationSecs > (durationByPath.get(path) ?? 0))) {
      durationByPath.set(path, res.durationSecs)
    }
  } catch (e) {
    console.warn('playlist waveform failed', e)
    peaksByPath.set(path, [])
  }
  await nextTick()
  drawWave(path)
  clearTimeout(waveRetry.get(path))
  waveRetry.delete(path)
  if (pumping && props.items.some((i) => i.path === path)) {
    waveRetry.set(path, setTimeout(() => {
      waveRetry.delete(path)
      if (props.items.some((i) => i.path === path)) void ensureWaveform(path, true)
    }, 1000))
  }
}

function syncFromItems() {
  const live = new Set(props.items.map((i) => i.path))
  for (const key of [...peaksByPath.keys()]) {
    if (!live.has(key)) {
      peaksByPath.delete(key)
      durationByPath.delete(key)
      playheadByPath.delete(key)
      hoverByPath.delete(key)
      anchorByPath.delete(key)
      canvasByPath.delete(key)
      peakLayerByPath.delete(key)
    }
  }

  for (const item of props.items) {
    void ensureWaveform(item.path)
    if (scrubPath.value === item.path || seekInFlight.value === item.path) {
      continue
    }
    const backendPos = Math.max(0, item.positionSecs ?? 0)
    const local = playheadByPath.get(item.path) ?? 0
    // Paused seek can briefly report 0 — keep local playhead if it was mid-file.
    const pos = (item.paused && local > 0.05 && backendPos < 0.05)
      ? local
      : backendPos
    playheadByPath.set(item.path, pos)
    anchorByPath.set(item.path, {
      originMs: Date.now() - pos * 1000,
      elapsedMs: pos * 1000,
      paused: !!item.paused,
    })
    drawWave(item.path)
  }
  ensureClock()
}

function ensureClock() {
  const anyRunning = props.items.some((i) => !i.paused)
  if (!anyRunning) {
    waveClock?.stop()
    waveClock = null
    return
  }
  if (waveClock) return
  waveClock = startThrottledClock(20, () => {
    const now = Date.now()
    let running = false
    for (const item of props.items) {
      if (item.paused || scrubPath.value === item.path) continue
      running = true
      const anchor = anchorByPath.get(item.path)
      const dur = durationByPath.get(item.path) || 0
      if (!anchor || dur <= 0) continue
      let sec = (now - anchor.originMs) / 1000
      if (item.looping && sec >= dur) {
        sec = sec % dur
        anchor.originMs = now - sec * 1000
        anchor.elapsedMs = sec * 1000
      } else {
        sec = Math.min(dur, sec)
      }
      playheadByPath.set(item.path, sec)
      drawWave(item.path)
    }
    if (!running) {
      waveClock = null
      return false
    }
    return true
  })
}

function drawWave(path: string) {
  const canvas = canvasByPath.get(path)
  if (!canvas) return
  const dpr = window.devicePixelRatio || 1
  const cssW = canvas.clientWidth || 180
  const cssH = canvas.clientHeight || 28
  let layer = peakLayerByPath.get(path)
  if (!layer) {
    layer = new PeakLayer()
    peakLayerByPath.set(path, layer)
  }
  if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
    canvas.width = Math.floor(cssW * dpr)
    canvas.height = Math.floor(cssH * dpr)
    layer.invalidate()
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const data = peaksByPath.get(path) || []
  blitPeaks(ctx, layer.ensure(cssW, cssH, dpr, data), cssW, cssH)
  const dur = durationByPath.get(path) || 0
  const hover = hoverByPath.get(path)
  drawPlayhead(
    ctx,
    cssW,
    cssH,
    dur,
    playheadByPath.get(path) || 0,
    hover != null && scrubPath.value !== path ? hover : null,
  )
}

function secFromPointer(path: string, e: PointerEvent) {
  const canvas = canvasByPath.get(path)
  const dur = durationByPath.get(path) || 0
  if (!canvas || dur <= 0) return 0
  const rect = canvas.getBoundingClientRect()
  const t = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
  const max = Math.max(0, dur - 0.05)
  return t * max
}

async function seekItem(path: string, sec: number) {
  const dur = durationByPath.get(path) || 0
  const max = dur > 0.08 ? dur - 0.05 : 0
  const clamped = Math.min(max, Math.max(0, sec))
  playheadByPath.set(path, clamped)
  anchorByPath.set(path, {
    originMs: Date.now() - clamped * 1000,
    elapsedMs: clamped * 1000,
    paused: props.items.find((i) => i.path === path)?.paused ?? false,
  })
  drawWave(path)
  seekInFlight.value = path
  try {
    await invoke('seek_playing', {
      positionSecs: clamped,
      soundPath: path,
    })
    emit('changed')
  } catch (e) {
    console.error(e)
  } finally {
    seekInFlight.value = null
  }
}

function onWavePointerDown(item: PlayingInfo, e: PointerEvent) {
  scrubPath.value = item.path
  hoverByPath.delete(item.path)
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  const sec = secFromPointer(item.path, e)
  playheadByPath.set(item.path, sec)
  scheduleScrubDraw(item.path)
}

function onWavePointerMove(item: PlayingInfo, e: PointerEvent) {
  const sec = secFromPointer(item.path, e)
  if (scrubPath.value === item.path) {
    playheadByPath.set(item.path, sec)
  } else if (scrubPath.value == null) {
    hoverByPath.set(item.path, sec)
  } else {
    return
  }
  scheduleScrubDraw(item.path)
}

function onWavePointerUp(item: PlayingInfo, e: PointerEvent) {
  if (scrubPath.value !== item.path) return
  scrubPath.value = null
  if (scrubDrawRaf != null) {
    cancelAnimationFrame(scrubDrawRaf)
    scrubDrawRaf = null
    scrubDrawPath = null
  }
  void seekItem(item.path, secFromPointer(item.path, e))
}

function onWavePointerLeave(path: string) {
  if (scrubPath.value === path) return
  hoverByPath.delete(path)
  scheduleScrubDraw(path)
}

async function toggleLoop(item: PlayingInfo) {
  try {
    const next = !item.looping
    await invoke('set_playing_loop', {
      looping: next,
      soundPath: item.path,
    })
    projectStore.setSoundLoopByPath(item.path, next)
    emit('changed')
  } catch (e) {
    console.error(e)
  }
}

async function toggleOne(item: PlayingInfo) {
  try {
    if (item.paused) {
      await invoke('resume_sound', { soundPath: item.path })
    } else {
      await invoke('pause_sound', { soundPath: item.path })
    }
    emit('changed')
  } catch (e) {
    console.error(e)
  }
}

async function stopOne(path: string) {
  try {
    await invoke('play_sound', {
      soundPath: path,
      deviceName: 'default',
      hostName: null,
      active: true,
      overlap: true,
    })
    emit('changed')
  } catch (e) {
    console.error(e)
  }
}

watch(
  () => props.items,
  () => syncFromItems(),
  { deep: true, immediate: true },
)

watch(playerLarge, () => {
  for (const path of [...peaksByPath.keys()]) {
    peaksByPath.delete(path)
    void ensureWaveform(path)
  }
})

onMounted(() => {
  window.addEventListener('resize', () => {
    for (const path of canvasByPath.keys()) drawWave(path)
  })
})

onUnmounted(() => {
  waveClock?.stop()
  waveClock = null
  for (const timer of waveRetry.values()) clearTimeout(timer)
  waveRetry.clear()
  if (scrubDrawRaf) {
    cancelAnimationFrame(scrubDrawRaf)
    scrubDrawRaf = null
    scrubDrawPath = null
  }
})
</script>
