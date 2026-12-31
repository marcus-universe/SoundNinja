<script setup lang="ts">
/**
 * The same board in every built-in theme, to scroll through sideways.
 *
 * The track is a plain scroll container that snaps, so touch, trackpad and
 * keyboard work without scripts. Scripts add the endless loop (copies of the
 * outer slides at both ends, left again as soon as one of them has come to
 * rest) and the turn every few seconds.
 */
import { THEMES } from '~/utils/themes'

const TURN_MS = 5000
/** Copies at each end: the slide that comes to rest there and the one that peeks in beside it. */
const EXTRA = 2

const { t } = useI18n()
const { chosen, calm, wanted, loops } = useMotionChoice()

const root = useTemplateRef<HTMLElement>('root')
const track = useTemplateRef<HTMLElement>('track')

const endless = ref(false)
const slides = computed(() => {
  const own = THEMES.map((theme, index) => ({ theme, index, key: theme.id, copy: false }))
  if (!endless.value) return own
  const copyOf = (slide: (typeof own)[number], end: string) => ({ ...slide, key: `${end}-${slide.key}`, copy: true })
  return [
    ...own.slice(-EXTRA).map((slide) => copyOf(slide, 'before')),
    ...own,
    ...own.slice(0, EXTRA).map((slide) => copyOf(slide, 'after')),
  ]
})
const lead = computed(() => (endless.value ? EXTRA : 0))

/** Position in `slides` of the slide in the middle, and of the one being scrolled to. */
const at = ref(0)
let target = 0
const current = computed(() => slides.value[at.value]?.index ?? 0)
const scrolling = ref(false)

const status = ref('')
/** Whether the scrolling comes from the person and not from the turn. */
let byHand = true

const inView = ref(false)
const hovered = ref(false)
const focused = ref(false)
const hidden = ref(false)
const turning = computed(
  () => endless.value && wanted.value && inView.value && !hovered.value && !focused.value && !hidden.value && !scrolling.value,
)

function leftOf(position: number): number {
  const el = track.value
  const slide = el?.children[position] as HTMLElement | undefined
  return el && slide ? slide.offsetLeft - (el.clientWidth - slide.offsetWidth) / 2 : 0
}

function goTo(position: number, hand: boolean) {
  target = position
  byHand = hand
  track.value?.scrollTo({ left: leftOf(position), behavior: calm.value ? 'instant' : 'smooth' })
}

function step(by: number, hand = true) {
  goTo(Math.min(Math.max((scrolling.value ? target : at.value) + by, 0), slides.value.length - 1), hand)
}

/** The slide has come to rest. From a copy the track moves on, unseen, to the slide itself. */
function settle() {
  const el = track.value
  if (!el) return
  const middle = el.scrollLeft + el.clientWidth / 2
  const distance = (position: number) => {
    const slide = el.children[position] as HTMLElement
    return Math.abs(slide.offsetLeft + slide.offsetWidth / 2 - middle)
  }
  let nearest = 0
  for (let i = 1; i < el.children.length; i++) if (distance(i) < distance(nearest)) nearest = i
  const index = slides.value[nearest]!.index
  if (slides.value[nearest]!.copy) {
    nearest = lead.value + index
    el.scrollTo({ left: leftOf(nearest), behavior: 'instant' })
  }
  const moved = nearest !== at.value
  at.value = nearest
  target = nearest
  scrolling.value = false
  if (moved && byHand) status.value = label(index)
  byHand = true
}

let quiet: ReturnType<typeof setTimeout> | undefined
function onScroll() {
  scrolling.value = true
  clearTimeout(quiet)
  // `scrollend` is newer than the rest of this; without it, silence has to do.
  quiet = setTimeout(settle, 'onscrollend' in window ? 1000 : 150)
}
function onScrollEnd() {
  clearTimeout(quiet)
  settle()
}

const label = (index: number) =>
  t('features.themeCarousel.slide', { name: THEMES[index]!.name, index: index + 1, total: THEMES.length })

let turn: ReturnType<typeof setTimeout> | undefined
watch([turning, at], () => {
  clearTimeout(turn)
  if (turning.value) turn = setTimeout(() => step(1, false), TURN_MS)
})

function onFocusOut(event: FocusEvent) {
  focused.value = !!root.value?.contains(event.relatedTarget as Node | null)
}
/** Pressing play means go, even though the button that was pressed has the focus now. */
function onMotionButton() {
  chosen.value = !loops.value
  if (chosen.value) focused.value = false
}
function onPointer(event: PointerEvent, over: boolean) {
  // A finger leaves no pointer behind that could rest here.
  if (event.pointerType !== 'touch') hovered.value = over
}
const onVisibility = () => {
  hidden.value = document.hidden
}
/** A new width moves every slide: stay on the same one. */
const stay = () => {
  if (!scrolling.value) track.value?.scrollTo({ left: leftOf(at.value), behavior: 'instant' })
}

let seen: IntersectionObserver | undefined
let sized: ResizeObserver | undefined
onMounted(async () => {
  endless.value = true
  at.value = target = lead.value
  await nextTick()
  if (!root.value || !track.value) return
  stay()
  sized = new ResizeObserver(stay)
  sized.observe(track.value)
  seen = new IntersectionObserver((entries) => {
    inView.value = entries.at(-1)!.isIntersecting
  }, { threshold: 0.4 })
  seen.observe(root.value)
  document.addEventListener('visibilitychange', onVisibility)
})
onBeforeUnmount(() => {
  clearTimeout(turn)
  clearTimeout(quiet)
  seen?.disconnect()
  sized?.disconnect()
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<template>
  <div
    ref="root"
    role="region"
    :aria-roledescription="t('features.themeCarousel.carousel')"
    :aria-label="t('features.themeCarousel.label')"
    @focusin="focused = true"
    @focusout="onFocusOut"
    @pointerenter="onPointer($event, true)"
    @pointerleave="onPointer($event, false)"
  >
    <div class="stage">
      <button
        type="button"
        class="round previous"
        :aria-label="t('features.themeCarousel.previous')"
        @click="step(-1)"
      >
        <Icon name="ri:arrow-left-line" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="round next"
        :aria-label="t('features.themeCarousel.next')"
        @click="step(1)"
      >
        <Icon name="ri:arrow-right-line" aria-hidden="true" />
      </button>

      <div
        ref="track"
        class="track"
        role="group"
        tabindex="0"
        :aria-label="t('features.themeCarousel.track')"
        @scroll.passive="onScroll"
        @scrollend="onScrollEnd"
      >
        <div
          v-for="(slide, position) in slides"
          :key="slide.key"
          class="slide"
          :class="{ resting: endless && position !== at }"
          :role="slide.copy ? undefined : 'group'"
          :aria-roledescription="slide.copy ? undefined : t('features.themeCarousel.slideRole')"
          :aria-label="slide.copy ? undefined : label(slide.index)"
          :aria-hidden="slide.copy || undefined"
        >
          <AppShot
            :src="`/screenshots/themes/${slide.theme.id}.webp`"
            :alt="slide.copy ? '' : t('features.themeCarousel.alt', { name: slide.theme.name })"
            :width="1280"
            :height="720"
            :active="position === at && !slide.copy"
            :control="false"
          />
        </div>
      </div>
    </div>

    <div class="picks">
      <button
        type="button"
        class="round"
        :aria-label="t(loops ? 'common.pauseMotion' : 'common.playMotion')"
        :title="t(loops ? 'common.pauseMotion' : 'common.playMotion')"
        @click="onMotionButton"
      >
        <Icon :name="loops ? 'ri:pause-fill' : 'ri:play-fill'" aria-hidden="true" />
      </button>
      <button
        v-for="(theme, index) in THEMES"
        :key="theme.id"
        type="button"
        class="pick"
        :aria-current="index === current ? 'true' : undefined"
        @click="goTo(lead + index, true)"
      >
        <span
          class="swatch"
          :style="{ backgroundColor: theme.bg, borderColor: theme.accent }"
          aria-hidden="true"
        />
        {{ theme.name }}
      </button>
    </div>
    <p class="sr-only" aria-live="polite">{{ status }}</p>
  </div>
</template>

<style scoped>
.stage {
  position: relative;
}

.track {
  display: flex;
  gap: 1rem;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scroll-snap-type: x mandatory;
  scrollbar-width: none;
  padding-block: 0.5rem 1.5rem;
}

.track::-webkit-scrollbar {
  display: none;
}

.track:focus-visible {
  outline-offset: -2px;
  border-radius: 1.5rem;
}

.slide {
  flex: none;
  width: min(86%, 60rem);
  scroll-snap-align: center;
  overflow: hidden;
  border-radius: 1.25rem;
  box-shadow: 0 0.75rem 1.5rem rgb(0 0 0 / 0.3);
  transition: opacity 0.3s ease;
}

.slide.resting {
  opacity: 0.45;
}

.round {
  display: grid;
  flex: none;
  place-items: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 9999px;
  background: rgb(26 30 37 / 0.85);
  color: #eee;
  font-size: 1.25rem;
  cursor: pointer;
}

.previous,
.next {
  position: absolute;
  z-index: 1;
  top: calc(50% - 0.5rem);
  translate: 0 -50%;
}

.previous {
  left: 0.5rem;
}

.next {
  right: 0.5rem;
}

.picks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding-inline: 1rem;
}

.pick {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.25rem;
  padding: 0.25rem 0.875rem 0.25rem 0.5rem;
  border: 2px solid transparent;
  border-radius: 9999px;
  background: #363f4d;
  color: #eee;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
}

.pick[aria-current] {
  border-color: hsl(189 100% 58%);
  background: #1a1e25;
}

.swatch {
  width: 1.25rem;
  height: 1.25rem;
  border: 0.25rem solid;
  border-radius: 9999px;
}

@media (hover: hover) {
  .round:hover {
    color: hsl(189 100% 58%);
  }

  .pick:hover {
    background: #434e5f;
  }
}

@media (pointer: coarse) {
  .round,
  .pick {
    min-width: 2.75rem;
    min-height: 2.75rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .slide {
    transition: none;
  }
}
</style>
