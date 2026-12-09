<!--
  The interface needs the desktop app behind it. When the page is opened
  anywhere else (the dev server's address in an ordinary browser), nothing
  it calls exists; it says so instead of failing call by call.
-->
<template>
  <AppShell v-if="hasHost" />
  <NoHost v-else />
</template>

<script setup lang="ts">
import { hasHost } from '~/utils/runtime'
</script>
