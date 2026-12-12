<template>
  <section>
    <h2 class="settings-content__title">{{ $t('settings.tabs.playback') }}</h2>

    <SettingsSection :title="$t('settings.playback.sounds')">
      <SettingRow
        :label="$t('settings.playback.stopOnRetrigger')"
        :hint="$t('settings.playback.stopOnRetriggerHint')"
        project
      >
        <UICheckbox v-model="stopOnRetrigger" />
      </SettingRow>

      <SettingRow
        :label="$t('settings.playback.overlapSounds')"
        :hint="$t('settings.playback.overlapSoundsHint')"
        project
      >
        <UICheckbox v-model="overlapSounds" />
      </SettingRow>
    </SettingsSection>

    <SettingsSection :title="$t('settings.playback.player')">
      <SettingRow :label="$t('settings.playback.showPlayer')" :hint="$t('settings.playback.showPlayerHint')" project>
        <UICheckbox v-model="showPlayer" />
      </SettingRow>

      <SettingRow
        v-if="showPlayer"
        :label="$t('settings.playback.playerLarge')"
        :hint="$t('settings.playback.playerLargeHint')"
        project
      >
        <UICheckbox v-model="playerLarge" />
      </SettingRow>

      <SettingRow
        v-if="showPlayer"
        :label="$t('settings.playback.showWaveform')"
        :hint="$t('settings.playback.showWaveformHint')"
        project
      >
        <UICheckbox v-model="showWaveform" />
      </SettingRow>
    </SettingsSection>

    <SettingsSection :title="$t('settings.playback.controls')">
      <SettingRow
        :label="$t('settings.playback.allowReorder')"
        :hint="$t('settings.playback.allowReorderHint')"
        project
      >
        <UICheckbox v-model="allowReorder" />
      </SettingRow>

      <SettingRow
        :label="$t('settings.playback.gifPlayOnHover')"
        :hint="$t('settings.playback.gifPlayOnHoverHint')"
        keywords="GIF"
        project
      >
        <UICheckbox v-model="gifPlayOnHover" />
      </SettingRow>
    </SettingsSection>
  </section>
</template>

<script setup lang="ts">
// All of these live in the project file: a board for a stream and one for
// a party can behave differently.
const stopOnRetrigger = projectSetting('stopOnRetrigger', onUnlessOff)
const overlapSounds = projectSetting('overlapSounds', offUnlessOn)
const showPlayer = projectSetting('showPlayer', onUnlessOff)
const playerLarge = projectSetting('playerLarge', offUnlessOn)
const showWaveform = projectSetting('showWaveform', onUnlessOff)
const allowReorder = projectSetting('allowReorder', onUnlessOff)
const gifPlayOnHover = projectSetting('gifPlayOnHover', onUnlessOff)
</script>
