<!--
  One AI model in the settings: to choose, with what it is for, and the buttons
  to download, remove and read about it.
-->
<template>
  <div class="model-card" :class="{ 'is-off': disabled }">
    <label class="model-card__pick">
      <input type="radio" :name="name" :value="model.id" :checked="checked" :disabled="disabled" @change="emit('pick')">
      <span class="model-card__text">
        <span class="model-card__name">
          {{ model.label }}
          <span v-if="badge" class="setting-row__badge">{{ badge }}</span>
        </span>
        <span class="settings-hint">{{ description }}</span>
      </span>
    </label>
    <div v-if="loading" class="download-progress">
      <UIProgress :value="percent" :label="$t('settings.performance.modelDownloading')" />
      <span class="settings-hint">{{ $t('settings.performance.modelDownloading') }} {{ percent }}%</span>
    </div>
    <div class="model-card__actions">
      <button v-if="loading" type="button" class="settings-btn settings-btn--nowrap" @click="emit('cancel')">
        {{ $t('settings.performance.modelCancel') }}
      </button>
      <button
        v-else-if="model.ready"
        type="button"
        class="settings-btn settings-btn--nowrap"
        :aria-label="`${$t('settings.performance.modelRemove')}: ${model.label}`"
        @click="emit('remove')"
      >{{ $t('settings.performance.modelRemove') }}</button>
      <button
        v-else-if="!disabled"
        type="button"
        class="settings-btn settings-btn--nowrap"
        :aria-label="`${$t('settings.performance.modelInstall')}: ${model.label}`"
        :disabled="busy"
        @click="emit('install')"
      >{{ $t('settings.performance.modelInstall') }}</button>
      <button
        type="button"
        class="settings-btn settings-btn--nowrap"
        :aria-label="`${$t('settings.performance.modelSource')}: ${model.label}`"
        @click="openInSystemBrowser(model.pageUrl)"
      >{{ $t('settings.performance.modelSource') }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { openInSystemBrowser } from '~/utils/openExternal'

defineProps<{
  model: { id: string; label: string; pageUrl: string; ready: boolean }
  /** What the radio buttons of one choice have in common. */
  name: string
  checked: boolean
  description: string
  badge?: string
  /** Not for this language. */
  disabled?: boolean
  /** This one is being downloaded. */
  loading: boolean
  percent: number
  /** Any is being downloaded. */
  busy: boolean
}>()

const emit = defineEmits<{ pick: []; install: []; cancel: []; remove: [] }>()
</script>
