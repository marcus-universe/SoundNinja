<script setup lang="ts">
const props = defineProps<{
  /** Raw text of the block. Rendered when no slot is given, and names the copy button. */
  code?: string
  preClass?: string
}>()

const { t } = useI18n()
const id = useId()

// Several bare "Copy" buttons are indistinguishable to screen readers,
// so name each one after the command it copies.
const copyLabel = computed(() => {
  const firstLine = (props.code ?? '').trim().split('\n')[0] ?? ''
  return firstLine
    ? t('common.copyCommand', { command: firstLine })
    : t('common.copy')
})
</script>

<template>
  <div class="copyable">
    <span class="copy">
      <!-- Wired by plugins/copy.client.ts through the `--copy` invoker command. -->
      <button
        type="button"
        class="copy-button"
        command="--copy"
        :commandfor="id"
        :aria-label="copyLabel"
        :data-copied-label="t('common.copied')"
        :data-failed-label="t('common.copyFailed')"
      >
        <Icon name="ri:file-copy-line" class="copy-icon" aria-hidden="true" />
        <Icon name="ri:check-line" class="copied-icon" aria-hidden="true" />
      </button>
      <!-- Confirmation bubble and live region in one; stays empty until a copy. -->
      <span class="tip" role="status" />
    </span>
    <pre :id="id" :class="preClass"><slot><code>{{ code }}</code></slot></pre>
  </div>
</template>
