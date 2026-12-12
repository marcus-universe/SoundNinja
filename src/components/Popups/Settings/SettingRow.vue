<!--
  One setting: its name, an optional hint below it, and the control in the
  slot. The row names the control inside (UICheckbox and UISelect pick the
  ids up by themselves; a plain input binds the slot's `labelId` and
  `describedBy`). It hides itself while a search runs that it does not
  match; `keywords` are further words it is found by.

  `layout`: `toggle` puts the control at the end of the line (switches,
  buttons), `field` gives the text a column and the control the rest (lists,
  inputs), `stacked` puts the control below the text.
-->
<template>
  <div
    v-show="matches"
    class="settings-group setting-row"
    :class="`settings-group--${layout}`"
  >
    <div class="settings-toggle-text">
      <span class="setting-row__name">
        <span :id="labelId" class="settings-label">{{ label }}</span>
        <span
          v-if="project"
          :id="badgeId"
          class="setting-row__badge"
          :title="$t('settings.projectBadgeHint')"
        >{{ $t('settings.projectBadge') }}</span>
      </span>
      <span v-if="hint" :id="hintId" class="settings-hint">{{ hint }}</span>
    </div>
    <slot :label-id="labelId" :described-by="describedBy" />
  </div>
</template>

<script setup lang="ts">
import { matchesWords } from '~/utils/settingsSearch'

const props = withDefaults(defineProps<{
  label: string
  hint?: string
  /** Stored in the project file rather than for this computer. */
  project?: boolean
  layout?: 'toggle' | 'field' | 'stacked'
  keywords?: string
}>(), {
  hint: '',
  project: false,
  layout: 'toggle',
  keywords: '',
})

const id = useId()
const labelId = `${id}-label`
const hintId = `${id}-hint`
const badgeId = `${id}-badge`

const describedBy = computed(() => {
  const ids = [props.hint ? hintId : '', props.project ? badgeId : ''].filter(Boolean)
  return ids.length ? ids.join(' ') : undefined
})

const words = useSettingsQuery()
const matches = computed(() => matchesWords(words.value, [props.label, props.hint, props.keywords]))
useSettingsMatch(matches)
provideSettingRowLabel({ labelId, describedBy })
</script>
