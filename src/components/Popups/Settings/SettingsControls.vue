<!--
  How the soundboard reacts to presses (behaviour), and the hotkeys. The
  behaviour lives in the project file: a board for a stream and one for a
  party can work differently. The hotkey lists are searched through the
  overlay's jump buttons, so they stay out of the search results.
-->
<template>
  <section>
    <h2 class="settings-content__title">{{ $t('settings.tabs.controls') }}</h2>

    <SettingsSubtabs tab="controls" :label="$t('settings.tabs.controls')">
      <SettingsSection sub="behavior" :title="$t('settings.controls.behavior')" heading="search">
        <SettingRow
          :label="$t('settings.controls.stopOnRetrigger')"
          :hint="$t('settings.controls.stopOnRetriggerHint')"
          project
        >
          <UICheckbox v-model="stopOnRetrigger" />
        </SettingRow>

        <SettingRow
          :label="$t('settings.controls.overlapSounds')"
          :hint="$t('settings.controls.overlapSoundsHint')"
          project
        >
          <UICheckbox v-model="overlapSounds" />
        </SettingRow>

        <SettingRow
          :label="$t('settings.controls.allowReorder')"
          :hint="$t('settings.controls.allowReorderHint')"
          project
        >
          <UICheckbox v-model="allowReorder" />
        </SettingRow>

        <SettingRow
          :label="$t('settings.controls.freePlacement')"
          :hint="$t('settings.controls.freePlacementHint')"
          project
        >
          <UICheckbox v-model="freePlacement" />
        </SettingRow>
      </SettingsSection>

      <SettingsHotkeys v-if="!searching" />
      <SettingsMidi v-if="!searching && !isRemote" />
    </SettingsSubtabs>
  </section>
</template>

<script setup lang="ts">
import { isRemote } from '~/utils/runtime'

const stopOnRetrigger = projectSetting('stopOnRetrigger', onUnlessOff)
const overlapSounds = projectSetting('overlapSounds', offUnlessOn)
const allowReorder = projectSetting('allowReorder', onUnlessOff)
const freePlacement = projectSetting('freePlacement', offUnlessOn)

const searching = computed(() => !!useSettingsSubtabs()?.searching.value)
</script>
