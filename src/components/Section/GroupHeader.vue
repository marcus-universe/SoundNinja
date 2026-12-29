<template>
    <!-- The whole strip moves the group; the button in it folds the group. -->
    <div class="sound-group__head">
        <button
            type="button"
            class="sound-group__toggle"
            tabindex="-1"
            data-nav-item
            :aria-expanded="open"
            :aria-controls="controls"
            @click="$emit('toggle')"
        >
            <Icons icon="chevron" custom-class="sound-group__chevron" aria-hidden="true" />
            <span class="sound-group__name" :style="nameColor ? { color: nameColor } : undefined">{{ name }}</span>
            <span v-if="playing" class="sound-group__playing" :title="$t('boardGroup.playing')">
                <span class="visually-hidden">{{ $t('boardGroup.playing') }}</span>
            </span>
            <span class="sound-group__count" aria-hidden="true">{{ sounds.length }}</span>
            <span class="visually-hidden">{{ $t('boardGroup.soundCount', { count: sounds.length }) }}</span>
        </button>
    </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  name: { type: String, required: true },
  nameColor: { type: String, default: '' },
  sounds: { type: Array, required: true },
  open: { type: Boolean, required: true },
  /** Id of the element the button folds. */
  controls: { type: String, required: true },
})
defineEmits(['toggle'])

/** A sound in a folded group is playing: its own button does not show it. */
const playing = computed(() => !props.open && props.sounds.some((s) => s.active))
</script>
