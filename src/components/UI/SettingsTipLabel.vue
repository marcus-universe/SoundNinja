<template>
  <div class="settings-label-info" :class="{ 'settings-label-info--fluid': fluid }">
    <component :is="labelFor ? 'label' : 'span'" ref="labelRef" class="settings-label" :for="labelFor">
      <slot />
    </component>
    <!-- A toggletip: the "i" is a button of its own that shows the hint on
         hover, focus, click and tap. -->
    <span v-if="tip" ref="rootRef" class="settings-info" v-on="rootEvents">
      <button
        type="button"
        class="settings-info-icon"
        :aria-label="$t('common.moreAbout', { name: labelText })"
        :aria-expanded="open"
        :aria-controls="tipId"
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
      </button>
      <Teleport :to="overlayHost()">
        <span
          :id="tipId"
          ref="tipRef"
          class="settings-info-icon__tip"
          :class="{ 'is-open': open }"
          role="tooltip"
          :style="style"
          v-on="tipEvents"
        >{{ tip }}</span>
      </Teleport>
    </span>
  </div>
</template>

<script setup lang="ts">
/** The label of a setting with an "i" next to it that explains the setting. */
import { overlayHost } from '~/utils/overlayHost'
import { useTip } from '~/composables/useTip'

defineProps<{
  /** The hint. Without one there is no "i". */
  tip: string
  /** Drop fixed label width (stacked Theme Creator rows). */
  fluid?: boolean
  /** Id of the control the label belongs to; makes the label a `<label>`. */
  labelFor?: string
}>()

const tipId = useId()
const rootRef = ref<HTMLElement | null>(null)
const tipRef = ref<HTMLElement | null>(null)
const labelRef = ref<{ $el?: HTMLElement } | HTMLElement | null>(null)
const labelText = ref('')

const { open, style, rootEvents, tipEvents } = useTip(rootRef, tipRef, {
  side: () => 'above',
  toggle: true,
})

/** The visible label, for the name of the "i" button. */
function readLabel() {
  const el = labelRef.value instanceof HTMLElement ? labelRef.value : labelRef.value?.$el
  labelText.value = (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
}

onMounted(readLabel)
onUpdated(readLabel)
</script>
