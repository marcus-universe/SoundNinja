<template>
    <div
        ref="tabContainerRef"
        class="TabContainer flex_c_h flex_start"
        :class="{ searchMove: appStore.Searchbar.SearchbarActive }"
        :style="activeTabUnderline ? { '--tab-list-underline': activeTabUnderline } : {}"
        data-nav-region="tabs"
        @wheel="onTabWheel"
    >
        <button
            type="button"
            class="tab grid_c"
            :class="{ active: 'All' === appStore.currentTab }"
            :aria-current="'All' === appStore.currentTab ? 'true' : undefined"
            tabindex="-1"
            data-nav-item
            @click="CheckTabContent('All')"
        >
            {{ $t('tabs.all') }}
        </button>

        <div ref="tabListRef" class="tab-list">
            <TabItem
                v-for="tab in projectStore.configFile.tabList"
                :key="tab.name"
                :tab-name="tab.name"
                :is-active="tab.name === appStore.currentTab"
                :tab-color="tab.color || ''"
                @select="CheckTabContent(tab.name)"
                @contextmenu="(e) => openTabMenu(e, tab.name)"
            />
        </div>

        <QuickInfo class="addTab-tip" :text="$t('tabs.addTab')" below>
          <button type="button" class="addTab-btn" :aria-label="$t('tabs.addTab')" aria-haspopup="dialog" @click="AddTab">
            <Icons custom-class="addTab icon" icon="add" />
          </button>
        </QuickInfo>

        <Transition name="fade">
            <RenameManyDialog v-if="appStore.PopupActive.active && appStore.PopupActive.type === 'renameSounds'" />
            <RenameField v-else-if="appStore.PopupActive.active" />
        </Transition>
    </div>
</template>

<script setup>
import Sortable from 'sortablejs'
import { parseOverride } from '~/utils/colorOverride'
import { DRAG_TOLERANCE_PX, createPressTracker } from '~/utils/dragClick'
import { wheelToTabScroll } from '~/utils/wheel'

const appStore = useAppStore()
const projectStore = useProjectStore()

const tabListRef = ref(null)
const tabContainerRef = ref(null)
let sortable = null
/** Follows each press on the tab strip so a drag that went nowhere can count as a click. */
const press = createPressTracker()
let detachPress = null
// The tab strip is one Tab stop; the arrow keys move along it.
useRovingFocus(tabContainerRef, '.tab')

const allowReorder = computed(() => projectStore.configFile?.settings?.allowReorder !== false)

const activeTabUnderline = computed(() => {
  const name = appStore.currentTab
  if (!name || name === 'All') return ''
  const tab = (projectStore.configFile?.tabList ?? []).find((t) => t.name === name)
  const o = parseOverride(tab?.color)
  return o.border || o.bg || ''
})

/** A mouse wheel scrolls the strip sideways; a trackpad scrolls it natively. */
function onTabWheel(e) {
  const list = tabListRef.value
  const step = list ? wheelToTabScroll(e) : null
  if (!step) return
  e.preventDefault()
  list.scrollBy({ left: step.left, behavior: step.smooth ? 'smooth' : 'auto' })
}

onMounted(() => {
  if (tabListRef.value) detachPress = press.attach(tabListRef.value)
  sortable = Sortable.create(tabListRef.value, {
    animation: 180,
    forceFallback: true,
    fallbackOnBody: true,
    // Dead zone before a press becomes a drag: without it any pointer
    // movement, even one pixel from an unsteady controller, started one.
    fallbackTolerance: DRAG_TOLERANCE_PX,
    // A finger rests a moment before it drags, so a swipe scrolls the strip.
    delay: 120,
    delayOnTouchOnly: true,
    disabled: !allowReorder.value,
    draggable: '.tab',
    ghostClass: 'drag-over',
    onEnd(evt) {
      const { oldIndex, newIndex, item, from } = evt
      if (oldIndex === newIndex || oldIndex == null || newIndex == null) {
        // The tab did not move and the pointer barely did: a click that
        // SortableJS took for a drag and whose click event it swallows.
        const name = item?.getAttribute('data-tab-name')
        if (name && press.wasClick()) CheckTabContent(name)
        return
      }
      // Undo SortableJS's DOM mutation so Vue owns the final order.
      from.removeChild(item)
      from.insertBefore(item, from.children[oldIndex] ?? null)
      const list = projectStore.configFile.tabList
      const fromTab = list[oldIndex]
      const toTab = list[newIndex]
      if (fromTab && toTab) {
        projectStore.reorderTabs(fromTab.name, toTab.name)
      }
    },
  })

  watch(
    [() => projectStore.configFile?.settings?.allowReorder],
    () => {
      sortable?.option('disabled', projectStore.configFile?.settings?.allowReorder === false)
    },
    { immediate: true }
  )
})

onUnmounted(() => {
  detachPress?.()
  detachPress = null
  sortable?.destroy()
  sortable = null
})

function AddTab() {
  appStore.setPopupActive({ active: true, type: 'addTab' })
}

function CheckTabContent(tab) {
  appStore.setCurrentTab(tab)
}

function openTabMenu(event, tabName) {
  appStore.openContextMenu({
    x: event.clientX,
    y: event.clientY,
    type: 'tab',
    targetName: tabName,
    targetIndex: -1,
  })
}
</script>

