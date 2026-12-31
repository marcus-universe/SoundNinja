<script setup lang="ts">
/**
 * A picture of the app. If it has a loop (see `SHOT_LOOPS`), the loop is laid
 * over the picture once that comes into view, and stops when it leaves it.
 * The picture stays for browsers without WebM or without scripts, and for
 * people who want less data; they can still start the loop.
 */
const props = withDefaults(
  defineProps<{
    /** Path in `public`, with a leading slash. */
    src: string
    alt: string
    width?: number
    height?: number
    /** For the picture at the top of the page. */
    eager?: boolean
    /** False for a picture that waits its turn, as in `ThemeCarousel`: it shows its first frame. */
    active?: boolean
    /** Whether it has a pause button of its own. */
    control?: boolean
  }>(),
  { width: 1600, height: 900, eager: false, active: true, control: true },
)

const { t } = useI18n()
const config = useRuntimeConfig()
const url = (path: string) =>
  path.startsWith('/') ? `${config.app.baseURL.replace(/\/$/, '')}${path}` : path

const loop = computed(() => SHOT_LOOPS[props.src])

const root = useTemplateRef<HTMLElement>('root')
const video = useTemplateRef<HTMLVideoElement>('video')

const { chosen, loops } = useMotionChoice()
const supported = ref(false)
const inView = ref(false)
/** The browser did not let the loop start by itself (iOS in low power mode): it starts with the first tap or key. */
const refused = ref(false)
/** The first frame is there, the loop can cover the picture. */
const shown = ref(false)

const moving = computed(() => loops.value && !refused.value)
// Stays loaded after the first time, so that it goes on where it stopped.
const loaded = ref(false)

let observer: IntersectionObserver | undefined

onMounted(() => {
  if (!loop.value || !root.value) return
  if (!document.createElement('video').canPlayType('video/webm; codecs="vp9"')) return
  supported.value = true
  observer = new IntersectionObserver(
    (entries) => {
      inView.value = entries.at(-1)!.isIntersecting
    },
    { rootMargin: '100px 0px' },
  )
  observer.observe(root.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
})

watch(
  [inView, moving, video, () => props.active],
  async () => {
    const plays = inView.value && moving.value && props.active
    if (plays) loaded.value = true
    const el = video.value
    if (!el) return
    if (!props.active) shown.value = false
    if (!plays) return el.pause()
    // Back in turn: from the first frame, which is the picture underneath.
    if (!shown.value) el.currentTime = 0
    el.muted = true
    try {
      await el.play()
    } catch (error) {
      if ((error as DOMException).name === 'NotAllowedError') refused.value = true
    }
  },
  { flush: 'post' },
)

const GESTURES = ['pointerup', 'keydown'] as const
function onGesture(event: Event) {
  // The button of the picture decides for itself.
  if (event.target instanceof Element && event.target.closest('.shot-toggle')) return
  refused.value = false
}
function listen(on: boolean) {
  for (const name of GESTURES) {
    if (on) window.addEventListener(name, onGesture)
    else window.removeEventListener(name, onGesture)
  }
}
watch(refused, listen)
onBeforeUnmount(() => listen(false))

function toggle() {
  const next = !moving.value
  refused.value = false
  chosen.value = next
}
</script>

<template>
  <!-- Only spans: in the docs this sits inside a paragraph. -->
  <span ref="root" class="app-shot relative block overflow-hidden">
    <img
      :src="url(src)"
      :alt="alt"
      :width="width"
      :height="height"
      :loading="eager ? undefined : 'lazy'"
      :fetchpriority="eager ? 'high' : undefined"
      decoding="async"
      class="block h-auto w-full"
    />
    <video
      v-if="supported && loaded && loop"
      ref="video"
      :src="url(loop)"
      :width="width"
      :height="height"
      class="absolute inset-0 h-full w-full transition-opacity duration-200"
      :class="shown ? 'opacity-100' : 'opacity-0'"
      muted
      loop
      playsinline
      disablepictureinpicture
      disableremoteplayback
      preload="auto"
      aria-hidden="true"
      tabindex="-1"
      @playing="shown = active"
      @error="supported = false"
    />
    <button
      v-if="supported && control"
      type="button"
      class="shot-toggle"
      :aria-label="t(moving ? 'common.pauseMotion' : 'common.playMotion')"
      :title="t(moving ? 'common.pauseMotion' : 'common.playMotion')"
      @click="toggle"
    >
      <Icon :name="moving ? 'ri:pause-fill' : 'ri:play-fill'" aria-hidden="true" />
    </button>
  </span>
</template>

<style scoped>
.shot-toggle {
  position: absolute;
  right: 0.5rem;
  bottom: 0.5rem;
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  border-radius: 9999px;
  background: rgb(26 30 37 / 0.8);
  color: #eee;
  font-size: 1.125rem;
  cursor: pointer;
}

.shot-toggle:focus-visible {
  outline-offset: -2px;
}

@media (hover: hover) {
  .shot-toggle:hover {
    color: hsl(189 100% 58%);
  }
}

@media (pointer: coarse) {
  .shot-toggle {
    width: 2.75rem;
    height: 2.75rem;
  }
}
</style>
