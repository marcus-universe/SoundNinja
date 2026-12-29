<template>
  <DialogField :title="$t('duplicates.title')" :error-message="error" @close="close">
    <p v-if="searching" class="dialog-text" role="status">{{ $t('duplicates.searching') }}</p>
    <p v-else-if="!groups.length && !error" class="dialog-text" role="status">{{ $t('duplicates.none') }}</p>
    <template v-else-if="groups.length">
      <p class="dialog-text duplicates__intro">{{ $t('duplicates.intro') }}</p>
      <ul class="duplicates" role="list">
        <li v-for="(group, at) in groups" :key="group.sounds.map((s) => s.path).join()" class="duplicates__group" :class="{ 'is-off': !group.merge }">
          <label class="duplicates__head">
            <input v-model="group.merge" type="checkbox">
            <span>{{ $t('duplicates.group', { count: group.sounds.length, size: sizeText(group.size, locale) }) }}</span>
          </label>
          <fieldset class="duplicates__sounds" :disabled="!group.merge">
            <legend class="visually-hidden">{{ $t('duplicates.keep') }}</legend>
            <label v-for="sound in group.sounds" :key="sound.path" class="duplicates__sound" :title="sound.path">
              <input v-model="group.keep" type="radio" :name="`keep-${at}`" :value="sound.path">
              <span class="duplicates__name">{{ sound.name }}</span>
              <span class="duplicates__path">{{ place(sound.path) }}</span>
              <span v-if="group.merge && group.keep === sound.path" class="duplicates__stays">{{ $t('duplicates.stays') }}</span>
            </label>
          </fieldset>
        </li>
      </ul>
      <p class="dialog-text duplicates__result" role="status">
        {{ $t('duplicates.result', { count: gone, size: sizeText(projectStore.folderRoot ? saved : 0, locale) }) }}
        {{ projectStore.folderRoot ? $t('duplicates.toTrash') : $t('duplicates.onDisk') }}
      </p>
    </template>
    <div class="flex_c_h gap1 dialog-actions">
      <UIButton @click="close">{{ groups.length ? $t('dialog.cancel') : $t('dialog.ok') }}</UIButton>
      <UIButton v-if="groups.length" :disabled="!gone" @click="merge">{{ $t('duplicates.merge') }}</UIButton>
    </div>
  </DialogField>
</template>

<script setup lang="ts">
/** Shows which sounds of the project are the same file twice, and merges the chosen ones. */
import { invoke } from '@tauri-apps/api/core'
import { duplicateGroups, sizeText, type DuplicateFiles, type DuplicateGroup } from '~/utils/duplicates'

const { t, locale } = useI18n()
const appStore = useAppStore()
const projectStore = useProjectStore()

const searching = ref(true)
const error = ref('')
const groups = ref<DuplicateGroup[]>([])

const chosen = computed(() => groups.value.filter((g) => g.merge))
const gone = computed(() => chosen.value.reduce((sum, g) => sum + g.sounds.length - 1, 0))
const saved = computed(() => chosen.value.reduce((sum, g) => sum + g.wasted, 0))

/** Where a file is, short: within the project folder without the way there. */
function place(path: string): string {
  const root = projectStore.folderRoot
  return root && path.startsWith(root) ? path.slice(root.length).replace(/^[\\/]+/, '') : path
}

onMounted(async () => {
  const files = projectStore.configFile.files
  try {
    const found = await invoke<DuplicateFiles[]>('find_duplicate_files', { paths: files.map((f) => f.path) })
    groups.value = duplicateGroups(files, found)
  } catch (e) {
    error.value = t('duplicates.failed', { error: String(e) })
  }
  searching.value = false
})

function close() {
  appStore.duplicatesActive = false
}

function merge() {
  projectStore.mergeDuplicates(groups.value)
  close()
}
</script>
