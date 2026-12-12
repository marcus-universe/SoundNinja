<!--
  A group of settings under a heading. While a search runs it shows only
  when one of its rows matches. Without a title it only groups, which is
  how the overlay wraps a whole tab in the search results.
-->
<template>
  <div v-show="visible" class="settings-section">
    <h3 v-if="title" class="settings-section-divider">{{ title }}</h3>
    <slot />
  </div>
</template>

<script setup lang="ts">
defineProps<{ title?: string }>()

const { visible } = useSettingsScope()
// The overlay reads it to tell when a search found nothing.
defineExpose({ visible })
</script>
