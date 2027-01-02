<!-- Which sound of the board is being edited, and the button that puts the new version there. -->
<template>
  <section class="rec-board" :aria-label="$t('recordEditor.boardSound', { name })">
    <Icons icon="edit-audio" />
    <p class="rec-board__name">{{ $t('recordEditor.boardSound', { name }) }}</p>
    <QuickInfo :text="$t('recordEditor.replaceSoundHint')" below>
      <button class="rec-btn rec-btn--primary" type="button" :disabled="disabled" @click="$emit('replace')">
        {{ $t('recordEditor.replaceSound') }}
      </button>
    </QuickInfo>
  </section>
</template>

<script setup lang="ts">
defineProps<{ name: string; disabled: boolean }>()
defineEmits<{ replace: [] }>()
</script>
