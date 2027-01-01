<!-- Record, listen, and where the playhead is. -->
<template>
  <div class="rec-transport">
    <QuickInfo :text="recording ? $t('recordEditor.stopRecord') : $t('recordEditor.record')" below>
      <button
        class="rec-record"
        :class="{ 'is-on': recording }"
        type="button"
        :disabled="busy"
        @click="$emit('record')"
      >
        <span class="rec-record__dot" />
      </button>
    </QuickInfo>
    <QuickInfo :text="playing ? $t('player.pause') : $t('player.play')" below>
      <button class="rec-btn rec-btn--icon" type="button" :disabled="!playable" @click="player.toggle()">
        <Icons :icon="playing ? 'pause' : 'play-arrow'" />
      </button>
    </QuickInfo>
    <QuickInfo :text="$t('player.stop')" below>
      <button class="rec-btn rec-btn--icon" type="button" :disabled="!playable" @click="player.stop()">
        <Icons icon="stop-square" />
      </button>
    </QuickInfo>

    <p class="rec-time">
      <span class="rec-time__now">{{ now }}</span>
      <span v-if="!recording" class="rec-time__all">/ {{ formatTime(duration) }}</span>
    </p>

    <div
      class="rec-level"
      role="meter"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="Math.round(level * 100)"
      :aria-label="$t('recordEditor.level')"
      :class="{ 'is-hot': level > 0.98 }"
    >
      <div class="rec-level__fill" :style="{ transform: `scaleX(${level})` }" />
    </div>

    <slot />
  </div>
</template>

<script setup lang="ts">
import type { SessionPlayer } from '~/composables/useSessionPlayer'
import type { TakeRecorder } from '~/composables/useTakeRecorder'
import { formatTime } from '~/utils/waveView'

// Both are read here, so that a level or a frame draws this bar again and
// not the whole editor.
const props = defineProps<{
  recorder: TakeRecorder
  player: SessionPlayer
  duration: number
  /** Something works on the recording. */
  busy: boolean
  /** There is something to listen to. */
  playable: boolean
}>()
defineEmits<{ record: [] }>()

const recording = computed(() => props.recorder.recording.value)
const level = computed(() => props.recorder.level.value)
const playing = computed(() => props.player.playing.value)
const now = computed(() => formatTime(recording.value ? props.recorder.duration.value : props.player.playhead.value))
</script>
