<!--
  The app's text button. `variant="danger"` is for an answer that throws
  work away. Never submits a form by accident: the type is always "button".
-->
<template>
  <button
    type="button"
    class="ui-btn"
    :class="{ 'ui-btn--full': fullWidth, 'ui-btn--danger': variant === 'danger' }"
    @click="$emit('click')"
  >
    <slot />
  </button>
</template>

<script setup>
defineProps({
  fullWidth: { type: Boolean, default: false },
  /** 'default' or 'danger'. */
  variant: { type: String, default: 'default' },
})
defineEmits(['click'])
</script>
