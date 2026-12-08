<template>
  <component
    :is="tooltips ? QuickInfo : 'span'"
    class="project-status-tip"
    :class="{ 'nav-tip': tooltips }"
    v-bind="tooltips ? { text: label, side } : {}"
  >
    <button
      type="button"
      class="project-status"
      :class="`is-${badge}`"
      :aria-label="label"
      :aria-disabled="badge === 'saving'"
      @click="act"
    >
      <!-- No value: a save does not always know how far it is, and the ring
           is too small to read one from. The label carries the percent. -->
      <progress v-if="badge === 'saving'" class="project-status__spinner" :aria-label="label" />
      <svg v-else class="project-status__glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path fill-rule="evenodd" :d="GLYPHS[badge]" />
      </svg>
    </button>
    <!-- Announces how a save ended. Empty in between, so nothing is read
         out while the user is editing. -->
    <span class="visually-hidden" role="status">{{ announcement }}</span>
  </component>
</template>

<script setup lang="ts">
import QuickInfo from '~/components/UI/QuickInfo.vue'
import { useProjectStatus } from '~/composables/useProjectStatus'
import type { StatusBadge } from '~/utils/projectStatus'

defineProps<{
  /** Show the state as a tooltip next to the button. */
  tooltips?: boolean
  /** Which side of the button the tooltip opens to. */
  side?: 'left' | 'right'
}>()

const { badge, label, announcement, act } = useProjectStatus()

const DISK = 'M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm2 2v5h8V5H7zm5 8a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'

/** One shape per state: no state is told apart by its colour alone. */
const GLYPHS: Record<Exclude<StatusBadge, 'saving'>, string> = {
  idle: DISK,
  // The same disk; the dot that marks it is drawn by the stylesheet.
  unsaved: DISK,
  saved: 'M9.2 16.6 4.9 12.3l-1.6 1.6 5.9 5.9L20.7 8.3l-1.6-1.6z',
  error: 'M12 3 1.5 21h21L12 3zm-1 7h2v6h-2v-6zm0 8h2v2h-2v-2z',
  conflict: 'M7 7h10l-3-3 1.4-1.4L20.8 8l-5.4 5.4L14 12l3-3H7V7zm10 10H7l3 3-1.4 1.4L3.2 16l5.4-5.4L10 12l-3 3h10v2z',
  warning: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-1 5h2v2h-2V7zm0 4h2v6h-2v-6z',
}
</script>
