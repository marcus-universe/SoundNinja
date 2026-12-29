<script setup lang="ts">
/**
 * A picture of the app. If it has a loop (see `SHOT_LOOPS`), the loop is laid
 * over the picture once that comes into view, and stops when it leaves it.
 * The picture stays for browsers without WebM, without scripts, and for people
 * who want less motion or less data; they can still start the loop.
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
  }>(),
  { width: 1600, height: 900, eager: false },
)

const { t } = useI18n()
const config = useRuntimeConfig()
const url = (path: string) =>
  path.startsWith('/') ? `${config.app.baseURL.replace(/\/$/, '')}${path}` : path

const loop = computed(() => SHOT_LOOPS[props.src])

const root = useTemplateRef<HTMLElement>('root')
const video = useTemplateRef<HTMLVideoElement>('video')

/** What was chosen with a button. Counts for all pictures of the site. */
const chosen = useState<boolean | null>('shot-loops-chosen', () => null)
const supported = ref(false)
const calm = ref(false)
const inView = ref(false)
/** The browser did not let the loop start by itself (iOS in low power mode). */
const refused = ref(false)
/** The first frame is there, the loop can cover the picture. */
const shown = ref(false)

const wanted = computed(() => chosen.value ?? !calm.value)
const moving = computed(() => wanted.value && !refused.value)
// Stays loaded after the first time, so that it goes on where it stopped.
const loaded = ref(false)

let observer: IntersectionObserver | undefined
let motion: MediaQueryList | undefined

function readMotion() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  calm.value = Boolean(motion?.matches || connection?.saveData)
}

onMounted(() => {
  if (!loop.value || !root.value) return
  if (!document.createElement('video').canPlayType('video/webm; codecs="vp9"')) return
  motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  readMotion()
  motion.addEventListener('change', readMotion)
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
  motion?.removeEventListener('change', readMotion)
})

watch(
  [inView, moving, video],
  async () => {
    if (inView.value && moving.value) loaded.value = true
    const el = video.value
    if (!el) return
    if (!inView.value || !moving.value) return el.pause()
    el.muted = true
    try {
      await el.play()
    } catch (error) {
      if ((error as DOMException).name === 'NotAllowedError') refused.value = true
    }
  },
  { flush: 'post' },
)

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
      class="absolute inset-0 h-full w-full"
      :class="shown ? 'opacity-100' : 'opacity-0'"
      muted
      loop
      playsinline
      disablepictureinpicture
      disableremoteplayback
      preload="auto"
      aria-hidden="true"
      tabindex="-1"
      @playing="shown = true"
      @error="supported = false"
    />
    <button
      v-if="supported"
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
