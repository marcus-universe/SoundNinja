<!-- How far the stem separation is, how long the rest takes, and a way out of it. -->
<template>
  <div class="rec-work">
    <Progress :value="shown" :get-value-label="valueLabel">
      <ProgressLabel>{{ work.label.value }}</ProgressLabel>
      <span class="rec-work__left">{{ summary }}</span>
      <ProgressTrack><ProgressIndicator /></ProgressTrack>
    </Progress>
    <button class="rec-btn" type="button" :disabled="work.stopping.value" @click="work.stop()">
      {{ $t('recordEditor.cancel') }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { Progress, ProgressIndicator, ProgressLabel, ProgressTrack } from '@ui-sdk/vue/progress'
import type { StemsWork } from '~/composables/useStemsWork'

const props = defineProps<{ work: StemsWork }>()

const shown = computed(() => (props.work.stopping.value ? null : props.work.percent.value))
const summary = computed(() => {
  if (props.work.stopping.value) return ''
  const percent = shown.value == null ? '' : `${Math.round(shown.value)} %`
  return [percent, props.work.timeLeft.value].filter(Boolean).join(' · ')
})
const valueLabel = () => summary.value || props.work.label.value
</script>
