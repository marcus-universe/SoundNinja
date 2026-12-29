<!--
  Renames the sounds the context menu was opened for: each in a field of its
  own, or all to one name with a number behind it, counted in board order.
-->
<template>
  <DialogField :title="$t('rename.renameSounds', { count: rows.length })" :error-message="error" @close="close">
    <form class="rename-many" @submit.prevent="accept">
      <fieldset class="rename-many__modes">
        <legend class="visually-hidden">{{ $t('rename.mode') }}</legend>
        <label v-for="m in MODES" :key="m.value" class="rename-many__mode">
          <input v-model="mode" type="radio" class="visually-hidden" :name="`${uid}-mode`" :value="m.value">
          <span>{{ $t(m.label) }}</span>
        </label>
      </fieldset>

      <template v-if="numbered">
        <UIInput
          v-model="base"
          autofocus
          autocomplete="off"
          :aria-label="$t('rename.placeholder')"
          :aria-describedby="`${uid}-preview`"
          :placeholder="$t('rename.placeholder')"
        />
        <p :id="`${uid}-preview`" class="rename-many__preview">{{ preview }}</p>
      </template>
      <ol v-else ref="listEl" class="rename-many__list">
        <li v-for="(row, i) in rows" :key="row.id">
          <UIInput
            v-model="row.name"
            :autofocus="i === 0"
            autocomplete="off"
            :enterkeyhint="i < rows.length - 1 ? 'next' : 'done'"
            :aria-label="row.was"
            :aria-invalid="error && !row.name.trim() ? 'true' : undefined"
            :placeholder="row.was"
            @focus="(e: FocusEvent) => (e.target as HTMLInputElement).select()"
            @keydown.enter="(e: KeyboardEvent) => onEnter(e, i)"
          />
        </li>
      </ol>

      <UIButton type="submit" :full-width="true">{{ $t('rename.confirm') }}</UIButton>
    </form>
  </DialogField>
</template>

<script setup lang="ts">
import { numberedNames, withoutNumber } from '~/utils/numberedNames'

const { t } = useI18n()
const appStore = useAppStore()
const projectStore = useProjectStore()
const uid = useId()

const MODES = [
  { value: 'each', label: 'rename.each' },
  { value: 'numbered', label: 'rename.numbered' },
]
/** As it was done last time, until the app is closed. */
const mode = useState('rename-many-mode', () => 'each')
const numbered = computed(() => mode.value === 'numbered')

// Kept by id: a sound's path can change while the dialog is open.
const sounds = new Map(projectStore.soundsAt(appStore.contextMenu.targetPaths).map((f) => [f.path, f]))
const rows = ref(appStore.contextMenu.targetPaths.flatMap((path) => {
  const f = sounds.get(path)
  return f ? [{ id: f.id, was: f.name, name: f.name }] : []
}))
const base = ref(withoutNumber(rows.value[0]?.name ?? ''))
const error = ref('')
const listEl = ref<HTMLElement | null>(null)

const PREVIEW_MAX = 3
const preview = computed(() => {
  if (!base.value.trim()) return ''
  const names = numberedNames(base.value, rows.value.length)
  if (names.length <= PREVIEW_MAX + 1) return names.join(', ')
  return [...names.slice(0, PREVIEW_MAX), '…', names.at(-1)].join(', ')
})

watch([numbered, base], () => { error.value = '' })

/** Enter goes to the next name, and confirms on the last one. */
function onEnter(e: KeyboardEvent, i: number) {
  // This Enter picks a word in a Japanese or Chinese input method. Safari says so only with 229.
  if (e.isComposing || e.keyCode === 229) return
  const next = listEl.value?.querySelectorAll('input')[i + 1]
  if (!next) return
  e.preventDefault()
  next.focus()
}

function accept() {
  const names = numbered.value
    ? (base.value.trim() ? numberedNames(base.value, rows.value.length) : [''])
    : rows.value.map((r) => r.name.trim())
  if (names.some((name) => !name)) {
    error.value = t('rename.emptyField')
    return
  }
  const pathById = new Map(projectStore.configFile.files.map((f) => [f.id, f.path]))
  projectStore.renameSounds(rows.value.flatMap((row, i) => {
    const path = pathById.get(row.id)
    return path ? [{ path, name: names[i]! }] : []
  }))
  close()
}

function close() {
  appStore.setPopupActive({ active: false, type: 'addTab' })
}
</script>
