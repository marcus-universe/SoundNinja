<template>
  <!-- Wide window: beside the board, which makes room (see `filter-open`). -->
  <Transition name="filter-blade">
    <aside
      v-if="appStore.filterPanelOpen && !narrow"
      class="filter-panel"
      :aria-label="$t('filter.title')"
      data-nav-region="filter"
    >
      <FilterControls />
    </aside>
  </Transition>
  <!-- Narrow window and phone: over the board. -->
  <Transition name="filter-blade">
    <ModalBase
      v-if="appStore.filterPanelOpen && narrow"
      class="filter-drawer"
      :label="$t('filter.title')"
      @close="appStore.setFilterPanelOpen(false)"
    >
      <div class="filter-panel filter-panel--drawer" data-dialog-content>
        <FilterControls closable @close="appStore.setFilterPanelOpen(false)" />
      </div>
    </ModalBase>
  </Transition>
</template>

<script setup lang="ts">
import { useNarrowWindow } from '~/utils/narrowWindow'

const appStore = useAppStore()
const narrow = useNarrowWindow()

// Board, tabs and search field leave the space free while it is there.
watchEffect(() => {
  document.documentElement.classList.toggle('filter-open', appStore.filterPanelOpen && !narrow.value)
})
// Made narrow, the window has the panel lying over the board, unasked.
watch(narrow, (now) => {
  appStore.setFilterPanelOpen(!now && appStore.Searchbar.SearchbarActive)
})
onBeforeUnmount(() => document.documentElement.classList.remove('filter-open'))
</script>
