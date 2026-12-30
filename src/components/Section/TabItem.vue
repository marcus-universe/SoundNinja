<template>
    <button
        type="button"
        class="tab grid_c"
        :class="{ active: isActive }"
        :aria-current="isActive ? 'true' : undefined"
        tabindex="-1"
        data-nav-item
        :style="tabStyle"
        :data-tab-name="tabName"
        @click="onClick"
        @pointerdown="onPointerDown"
        @pointermove="lp.move"
        @pointerup="lp.end"
        @pointercancel="lp.end"
        @contextmenu.prevent="(e) => $emit('contextmenu', e)"
    >
        {{ tabName }}
    </button>
</template>

<script setup>
import { parseOverride } from '~/utils/colorOverride'
import { readableOr } from '~/utils/contrast'
import { withAlpha } from '~/utils/themeTokens'
import { useLongPress } from '~/utils/longPress'

const props = defineProps({
  tabName: { type: String, required: true },
  isActive: { type: Boolean, default: false },
  tabColor: { type: String, default: '' },
})
const emit = defineEmits(['select', 'contextmenu'])
const lp = useLongPress()

function onPointerDown(e) {
  lp.start(e, (x, y) => {
    emit('contextmenu', { preventDefault() {}, stopPropagation() {}, clientX: x, clientY: y })
  })
}

function onClick(e) {
  if (lp.eaten(e)) return
  emit('select')
}

// Resolve per-tab override → --tab-* CSS vars (falls back to theme tokens).
const tabStyle = computed(() => {
  const o = parseOverride(props.tabColor)
  const style = {}
  // Legacy single-hex override: treat as accent → bg tint + border.
  if (o.border && !o.bg && !o.text) {
    style['--tab-bg'] = withAlpha(o.border, 0.2)
    style['--tab-bg-hover'] = withAlpha(o.border, 0.4)
    style['--tab-border'] = o.border
    style['--tab-border-hover'] = o.border
    style['--tab-text-active'] = readableOr('#eeeeee', o.border)
  } else {
    if (o.bg) style['--tab-bg'] = o.bg
    if (o.bgHover) style['--tab-bg-hover'] = o.bgHover
    if (o.text) {
      style['--tab-text'] = o.text
      style['--tab-text-active'] = o.text
    } else if (o.border) {
      style['--tab-text-active'] = readableOr('#eeeeee', o.border)
    }
    if (o.textHover) style['--tab-text-hover'] = o.textHover
    if (o.border) style['--tab-border'] = o.border
    if (o.borderHover) style['--tab-border-hover'] = o.borderHover
  }
  return style
})
</script>
