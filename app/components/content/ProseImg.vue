<script setup lang="ts">
// The pictures of the docs. All are 16:9 shots of the app (see
// `scripts/screenshots.sh` in the app's repository), so the space is known
// before they are loaded.
defineProps<{ src: string; alt?: string }>()
</script>

<template>
  <AppShot :src="src" :alt="alt ?? ''" />
</template>
