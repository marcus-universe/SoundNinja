<script setup lang="ts">
const route = useRoute()

// Static hosts serve `/download/`, the prerenderer rendered `/download`.
// Both are one page: a stable key stops it remounting (and fading) on first load.
const pageKey = computed(() => route.path.replace(/\/+$/, '') || '/')
</script>

<template>
  <NuxtLayout>
    <NuxtPage :page-key="pageKey" />
  </NuxtLayout>
</template>
