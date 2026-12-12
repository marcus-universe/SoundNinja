<!--
  A group of settings under a heading. While a search runs it shows only
  when one of its rows matches. Without a title it only groups, which is
  how the overlay wraps a whole tab in the search results.

  `sub` puts the section on a sub-tab (see `~/utils/settingsTabs`): it shows
  only while that sub-tab is selected, or while a search runs. A heading
  that repeats the sub-tab's name is shown only in the search results
  (`heading="search"`), where it says where a row comes from.
-->
<template>
  <div v-show="visible && onSubtab" class="settings-section">
    <h3 v-if="title && showHeading" class="settings-section-divider">{{ title }}</h3>
    <slot />
  </div>
</template>

<script setup lang="ts">
import { tabOfSubtab } from '~/utils/settingsTabs'

const props = withDefaults(defineProps<{
  title?: string
  sub?: string
  heading?: 'always' | 'search'
}>(), { title: undefined, sub: undefined, heading: 'always' })

const { visible } = useSettingsScope()
const subtabs = useSettingsSubtabs()

const onSubtab = computed(() => {
  if (!props.sub || !subtabs || subtabs.searching.value) return true
  const tab = tabOfSubtab(props.sub)
  return !tab || subtabs.current(tab) === props.sub
})
const showHeading = computed(() => props.heading === 'always' || !!subtabs?.searching.value)

// The overlay reads it to tell when a search found nothing.
defineExpose({ visible })
</script>
