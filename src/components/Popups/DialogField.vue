<template>
  <Teleport to="body">
    <div class="dialog-box" @click.self="closable && $emit('close')">
      <div class="dialog-panel flex_c_v gap1">
        <div class="dialog-header flex_c_h flex_space_between w100">
          <h2 class="dialog-title">{{ title }}</h2>
          <DialogCloseButton v-if="closable" @close="$emit('close')" />
        </div>
        <p v-if="errorMessage" class="dialog-error">{{ errorMessage }}</p>
        <div class="dialog-content flex_c_v gap1">
          <slot />
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  errorMessage: { type: String, default: '' },
  /** False for a dialog that is up exactly as long as the work it shows. */
  closable: { type: Boolean, default: true },
})
defineEmits(['close'])
</script>
