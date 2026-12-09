<!--
  The element every modal of the app is built on: a native <dialog>, opened
  with showModal() for as long as the component exists. The parent decides
  with v-if whether there is a dialog and gets `close` when the user asks to
  leave (Escape, a click beside the panel).

  The dialog itself is an empty box over the whole window. Inside it lies the
  scrim, the dimmed area, which takes the classes given to the component and
  holds the panel from the slot. Menus, tooltips and the title bar are put
  beside the scrim while the dialog is open (see `utils/overlayHost.ts`);
  that is why the dialog must not be what is dimmed or blurred: a filter on
  it would make those neighbours scroll and clip with it.

  tabindex="-1": a dialog with no control of its own (a progress bar) takes
  the focus itself, see `focusStart` in useModalDialog.ts.
-->
<template>
  <dialog
    ref="el"
    class="modal-base"
    tabindex="-1"
    :aria-labelledby="labelledby || undefined"
    :aria-label="labelledby ? undefined : label || undefined"
    @cancel="onCancel"
    @close="onClose"
    @pointerdown="onPointerDown"
    @pointerup="onPointerUp"
  >
    <div ref="scrim" class="modal-base__scrim" v-bind="$attrs">
      <slot />
    </div>
  </dialog>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  /** Id of the heading that names the dialog. */
  labelledby?: string
  /** The dialog's name when it has no visible heading. */
  label?: string
  /** False for a dialog that is up exactly as long as the work it shows. */
  closable?: boolean
}>(), {
  labelledby: '',
  label: '',
  closable: true,
})

const emit = defineEmits<{
  close: []
}>()

const el = ref<HTMLDialogElement | null>(null)
const scrim = ref<HTMLElement | null>(null)
const { onCancel, onClose, onPointerDown, onPointerUp } = useModalDialog(el, {
  closable: () => props.closable,
  onDismiss: () => emit('close'),
  isBeside: (target) => target === scrim.value,
})
</script>
