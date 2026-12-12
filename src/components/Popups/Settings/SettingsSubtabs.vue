<!--
  The sub-tabs of one settings tab, and the panel they switch. The sections
  inside name their sub-tab (`<SettingsSection sub="…">`) and show only on
  it. While a search runs there is no tab row: the results come from every
  sub-tab.

  Keyboard: one Tab stop on the selected sub-tab; the arrow keys, Home and
  End move between them, and the selection follows the focus (a controller
  moving the focus selects the same way).
-->
<template>
  <div v-if="list.length > 1 && !searching" class="settings-subtabs">
    <div
      ref="listEl"
      class="settings-subtabs__list"
      role="tablist"
      :aria-label="label"
      @keydown="onKey"
    >
      <button
        v-for="sub in list"
        :id="tabId(sub.id)"
        :key="sub.id"
        type="button"
        role="tab"
        class="settings-subtabs__tab"
        :aria-selected="sub.id === current"
        :tabindex="sub.id === current ? 0 : -1"
        @focus="select(sub.id)"
        @click="select(sub.id)"
      >
        {{ $t(sub.label) }}
      </button>
    </div>
    <div role="tabpanel" :aria-labelledby="tabId(current)">
      <slot />
    </div>
  </div>
  <slot v-else />
</template>

<script setup lang="ts">
import { isRemote } from '~/utils/runtime'
import { subtabsOf } from '~/utils/settingsTabs'

const props = defineProps<{
  /** The settings tab, a key of `SETTINGS_SUBTABS`. */
  tab: string
  /** Name of the tab row, usually the tab's title. */
  label: string
}>()

const state = useSettingsSubtabs()
const list = computed(() => subtabsOf(props.tab, isRemote))
const searching = computed(() => !!state?.searching.value)
const current = computed(() => state?.current(props.tab) ?? list.value[0]?.id ?? '')
const listEl = ref<HTMLElement | null>(null)
const uid = useId()

const tabId = (sub: string) => `${uid}-${sub}`

function select(sub: string) {
  if (sub !== current.value) state?.select(props.tab, sub)
}

function focusTab(index: number) {
  const tabs = [...(listEl.value?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])]
  const el = tabs[(index + tabs.length) % tabs.length]
  el?.focus()
  // Only the tab row scrolls when it is wider than the panel.
  el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function onKey(e: KeyboardEvent) {
  if (e.altKey || e.ctrlKey || e.metaKey) return
  const at = list.value.findIndex((s) => s.id === current.value)
  const next = e.key === 'ArrowRight' ? at + 1
    : e.key === 'ArrowLeft' ? at - 1
      : e.key === 'Home' ? 0
        : e.key === 'End' ? list.value.length - 1
          : null
  if (next == null) return
  e.preventDefault()
  focusTab(next)
}
</script>
