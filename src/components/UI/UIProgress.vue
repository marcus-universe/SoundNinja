<!--
  The app's progress bar: a native <progress>. With a value it shows how far
  the work is; without one it shows that work is going on and not how far.
  Name it with `labelledby` (the id of a visible text) or with `label`.
-->
<template>
  <progress
    class="ui-progress"
    max="100"
    :value="value ?? undefined"
    :aria-labelledby="labelledby || undefined"
    :aria-label="labelledby ? undefined : label || undefined"
  />
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  /** 0 to 100, or nothing while the amount of work is not known. */
  value?: number | null
  labelledby?: string
  label?: string
}>(), {
  value: null,
  labelledby: '',
  label: '',
})
</script>
