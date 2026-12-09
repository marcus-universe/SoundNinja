<template>
  <span ref="rootRef" class="qtip" v-on="rootEvents">
    <slot />
    <!-- Always in the page, also when hidden or switched off: it may be the
         name of the button it belongs to (see linkTip). -->
    <Teleport :to="overlayHost()">
      <span
        :id="tipId"
        ref="tipRef"
        class="qtip__tip"
        :class="{ 'is-open': open }"
        role="tooltip"
        :style="style"
        v-on="tipEvents"
      >{{ text }}</span>
    </Teleport>
  </span>
</template>

<script setup lang="ts">
/**
 * The tooltip of an icon button: shows on hover, on keyboard focus and after
 * a long press. See `useTip` for how it behaves.
 */
import { overlayHost } from '~/utils/overlayHost'
import { linkTip, useTip, type TipSide } from '~/composables/useTip'

const props = defineProps<{
  text: string
  /** Below the button instead of above. */
  below?: boolean
  /** Beside the button (the navbar). Wins over `below`. */
  side?: 'left' | 'right'
  /** Shows no tip. The text still names the button for screen readers. */
  disabled?: boolean
}>()

const tipId = useId()
const rootRef = ref<HTMLElement | null>(null)
const tipRef = ref<HTMLElement | null>(null)

const { open, style, hide, rootEvents, tipEvents } = useTip(rootRef, tipRef, {
  side: (): TipSide => props.side ?? (props.below ? 'below' : 'above'),
  disabled: () => !!props.disabled,
})

watch(() => props.disabled, (off) => {
  if (off) hide()
})

let unlink = () => {}
function relink() {
  unlink()
  unlink = rootRef.value ? linkTip(rootRef.value, tipId, props.text) : () => {}
}

onMounted(relink)
watch(() => props.text, () => nextTick(relink))
onBeforeUnmount(() => unlink())
</script>
