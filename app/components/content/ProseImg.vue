<script setup lang="ts">
// The pictures of the docs. All are 16:9 shots of the app (see
// `scripts/screenshots.sh` in the app's repository), so the space is known
// before they are loaded.
const props = defineProps<{ src: string; alt?: string }>()

const config = useRuntimeConfig()
const url = computed(() =>
  props.src.startsWith('/')
    ? `${config.app.baseURL.replace(/\/$/, '')}${props.src}`
    : props.src,
)
</script>

<template>
  <img :src="url" :alt="alt ?? ''" width="1600" height="900" loading="lazy" decoding="async" />
</template>
