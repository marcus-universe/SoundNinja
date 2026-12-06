<script setup lang="ts">
// Overrides the default docs code block to add a copy button.
defineProps<{
  code?: string
  language?: string | null
  filename?: string | null
  highlights?: number[]
  meta?: string | null
  class?: string | null
}>()
</script>

<template>
  <CodeBlock :code="code" :pre-class="$props.class ?? undefined">
    <slot />
  </CodeBlock>
</template>
