<template>
  <Teleport to="body">
    <ModalBase class="dialog-box" :labelledby="titleId" :closable="closable" @close="$emit('close')">
      <div class="dialog-panel flex_c_v gap1">
        <div class="dialog-header flex_c_h flex_space_between w100">
          <h1 :id="titleId" class="dialog-title">{{ title }}</h1>
          <DialogCloseButton v-if="closable" @close="$emit('close')" />
        </div>
        <p v-if="errorMessage" class="dialog-error" role="alert">{{ errorMessage }}</p>
        <div class="dialog-content flex_c_v gap1" data-dialog-content>
          <slot />
        </div>
      </div>
    </ModalBase>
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

const titleId = useId()
</script>
