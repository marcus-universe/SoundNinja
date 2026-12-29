<template>
  <!-- Cannot be closed: it is up exactly as long as the work it shows. -->
  <DialogField :title="title" :closable="false">
    <div class="project-progress">
      <div class="project-progress__head">
        <span :id="labelId" class="project-progress__label">{{ label }}</span>
        <span v-if="percent != null" class="project-progress__pct">{{ percent }}%</span>
      </div>
      <!-- Without a value the bar shows that work is going on, not how far it is. -->
      <UIProgress :value="percent" :labelledby="labelId" />
      <div v-if="dialog.kind === 'copying'" class="project-progress__actions">
        <UIButton :disabled="cancelled" @click="cancel">{{ $t('dialog.cancel') }}</UIButton>
      </div>
    </div>
  </DialogField>
</template>

<script setup lang="ts">
import type { ProgressDialog } from '~/stores/projectActivity'
import { cancelCopy } from '~/utils/projectSession'

const props = defineProps<{ dialog: ProgressDialog }>()

const { t } = useI18n()
const labelId = useId()

/** It ends after the file it is at, which can take a moment. */
const cancelled = ref(false)
function cancel() {
  cancelled.value = true
  cancelCopy()
}
watch(() => props.dialog.kind, () => { cancelled.value = false })

const title = computed(() => {
  switch (props.dialog.kind) {
    case 'transfer': return props.dialog.title
    case 'saving': return t('common.saving')
    case 'copying': return t('projectFolder.copying')
    default: return t('openProgress.title')
  }
})

const label = computed(() => {
  switch (props.dialog.kind) {
    case 'transfer': return props.dialog.label
    case 'saving': return t(`saveProgress.${props.dialog.phase}`)
    case 'copying': return t('projectFolder.copied', { count: props.dialog.done, total: props.dialog.total })
    default: return t(`openProgress.${props.dialog.phase}`)
  }
})

const percent = computed(() => ('percent' in props.dialog ? props.dialog.percent : null))
</script>
