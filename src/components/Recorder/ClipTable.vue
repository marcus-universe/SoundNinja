<!-- The clips set aside, each with its name, and what can be done with one. -->
<template>
  <section class="rec-clips" :aria-labelledby="titleId">
    <div class="rec-clips__head">
      <h3 :id="titleId" class="rec-clips__title">
        {{ $t('recordEditor.queueTitle') }}<template v-if="clips.length"> ({{ clips.length }})</template>
      </h3>
      <label v-if="clips.length > 1" class="rec-check">
        <input
          type="checkbox"
          :checked="chosen === clips.length"
          :indeterminate="chosen > 0 && chosen < clips.length"
          @change="chooseAll"
        >
        {{ $t('recordEditor.selectAll') }}
      </label>
    </div>

    <p v-if="!clips.length" class="rec-clips__empty">{{ $t('recordEditor.queueEmpty') }}</p>
    <ul v-else class="rec-clips__list">
      <li v-for="clip in clips" :key="clip.id" class="rec-clip" :class="{ 'is-chosen': clip.selected }">
        <label class="rec-check rec-check--only">
          <input v-model="clip.selected" type="checkbox" :aria-label="$t('recordEditor.importClip', { name: clip.name })">
        </label>
        <input
          v-model="clip.name"
          class="rec-input"
          type="text"
          autocomplete="off"
          spellcheck="false"
          :aria-label="$t('recordEditor.clipName')"
          :aria-invalid="badNames.has(clip.id) || undefined"
          :aria-describedby="badNames.has(clip.id) ? problemId : undefined"
        >
        <span class="rec-clip__time">{{ formatTime(clip.duration) }}</span>
        <span class="rec-clip__tools">
          <QuickInfo :text="$t('player.play')">
            <button class="rec-btn rec-btn--icon" type="button" :disabled="busy" @click="$emit('play', clip)"><Icons icon="play-arrow" /></button>
          </QuickInfo>
          <QuickInfo :text="$t('recordEditor.saveAsFile')">
            <button class="rec-btn rec-btn--icon" type="button" :disabled="busy" @click="$emit('save', clip)"><Icons icon="save" /></button>
          </QuickInfo>
          <QuickInfo :text="$t('recordEditor.removeFromQueue')">
            <button class="rec-btn rec-btn--icon" type="button" :disabled="busy" @click="$emit('remove', clip)"><Icons icon="delete" /></button>
          </QuickInfo>
        </span>
      </li>
    </ul>
    <p v-if="badNames.size" :id="problemId" class="rec-warning">{{ $t('recordEditor.duplicateNames') }}</p>
  </section>
</template>

<script setup lang="ts">
import type { Clip } from '~/composables/useClipList'
import { formatTime } from '~/utils/waveView'

defineProps<{ badNames: ReadonlySet<number>; busy: boolean }>()
defineEmits<{ play: [clip: Clip]; save: [clip: Clip]; remove: [clip: Clip] }>()
const clips = defineModel<Clip[]>('clips', { required: true })

const titleId = useId()
const problemId = useId()
const chosen = computed(() => clips.value.filter((clip) => clip.selected).length)

function chooseAll(e: Event) {
  const on = (e.target as HTMLInputElement).checked
  for (const clip of clips.value) clip.selected = on
}
</script>
