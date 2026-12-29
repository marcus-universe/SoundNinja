<template>
  <header class="filter-panel__head">
    <h2 class="filter-panel__heading">{{ $t('filter.title') }}</h2>
    <button
      v-if="appStore.boardFiltered || sortMode !== 'user'"
      type="button"
      class="filter-panel__link"
      @click="appStore.clearBoardFilters()"
    >{{ $t('filter.reset') }}</button>
    <DialogCloseButton v-if="closable" @click="$emit('close')" />
  </header>

  <section class="filter-panel__section">
    <div class="filter-panel__row">
      <h3 class="filter-panel__title">{{ $t('filter.tags') }}</h3>
      <button
        type="button"
        class="filter-panel__link"
        :aria-expanded="editing"
        @click="appStore.filterEditTags = !editing"
      >{{ editing ? $t('filter.doneEditing') : $t('filter.editTags') }}</button>
    </div>

    <template v-if="!editing">
      <p v-if="!tags.length" class="filter-panel__empty">{{ $t('filter.noTags') }}</p>
      <div v-else class="filter-panel__chips">
        <button
          v-for="tag in tags"
          :key="tag.id"
          type="button"
          class="tag-chip"
          :class="{ 'is-on': selectedTags.has(tag.id) }"
          :style="{ '--tag-color': tag.color }"
          :aria-pressed="selectedTags.has(tag.id)"
          @click="appStore.toggleSelectedTag(tag.id)"
        >
          <span class="tag-chip__dot" />
          <span class="tag-chip__name">{{ tag.name }}</span>
          <span class="tag-chip__count">{{ tagCounts.get(tag.id) ?? 0 }}</span>
        </button>
      </div>
    </template>

    <template v-else>
      <ul v-if="tags.length" class="filter-panel__tags" role="list">
        <li v-for="tag in tags" :key="tag.id" class="filter-panel__tag">
          <ColorField
            field-class="filter-panel__color"
            :model-value="tag.color"
            :label="`${$t('filter.tagColor')}: ${tag.name}`"
            @update:model-value="onColor(tag.id, $event)"
          />
          <input
            class="filter-panel__input"
            type="text"
            :value="tag.name"
            :maxlength="TAG_NAME_MAX"
            :aria-label="`${$t('filter.tagName')}: ${tag.name}`"
            autocomplete="off"
            @change="onRename(tag, $event)"
            @keydown.enter="blurUnlessComposing"
          >
          <button
            type="button"
            class="filter-panel__icon-btn"
            :aria-label="`${$t('filter.deleteTag')}: ${tag.name}`"
            :title="$t('filter.deleteTag')"
            @click="projectStore.removeTag(tag.id)"
          >
            <Icons icon="delete" custom-class="filter-panel__icon" />
          </button>
        </li>
      </ul>
      <form class="filter-panel__add" @submit.prevent="addTag">
        <ColorField v-model="newColor" field-class="filter-panel__color" :label="$t('filter.tagColor')" />
        <input
          v-model="newName"
          class="filter-panel__input"
          type="text"
          :placeholder="$t('filter.tagName')"
          :aria-label="$t('filter.tagName')"
          :maxlength="TAG_NAME_MAX"
          autocomplete="off"
        >
        <button type="submit" class="filter-panel__add-btn">{{ $t('filter.addTag') }}</button>
      </form>
    </template>
  </section>

  <section v-if="types.length" class="filter-panel__section">
    <h3 class="filter-panel__title">{{ $t('filter.fileTypes') }}</h3>
    <div class="filter-panel__chips">
      <button
        v-for="{ type, count } in types"
        :key="type"
        type="button"
        class="tag-chip"
        :class="{ 'is-on': selectedTypes.has(type) }"
        :aria-pressed="selectedTypes.has(type)"
        @click="appStore.toggleFileType(type)"
      >
        <span class="tag-chip__name">{{ type.toUpperCase() }}</span>
        <span class="tag-chip__count">{{ count }}</span>
      </button>
    </div>
  </section>

  <fieldset class="filter-panel__section filter-panel__sort">
    <legend class="filter-panel__title">{{ $t('filter.sort') }}</legend>
    <label v-for="opt in sortOpts" :key="opt.id" class="filter-panel__sort-row">
      <input
        type="radio"
        name="board-sort"
        :value="opt.id"
        :checked="sortMode === opt.id"
        @change="projectStore.setSortMode(opt.id)"
      >
      <span>{{ $t(opt.key) }}</span>
    </label>
  </fieldset>
</template>

<script setup lang="ts">
/** What the filter panel holds: tags with their editor, file types, order of the board. */
import { fileTypesIn } from '~/utils/boardFilter'
import { normalizeSortMode, type SortMode, type SoundTag } from '~/utils/db'

defineProps<{ closable?: boolean }>()
defineEmits<{ close: [] }>()

const appStore = useAppStore()
const projectStore = useProjectStore()

const TAG_NAME_MAX = 32
const TAG_COLORS = ['#00d4ff', '#f86d6d', '#ffd166', '#06d6a0', '#c77dff', '#ffa94d'] as const

const newName = ref('')
const newColor = ref<string>(TAG_COLORS[0])

const editing = computed(() => appStore.filterEditTags)
const tags = computed(() => projectStore.configFile.tags ?? [])
const selectedTags = computed(() => new Set(appStore.selectedTagIds))
const selectedTypes = computed(() => new Set(appStore.selectedFileTypes))
const sortMode = computed(() => normalizeSortMode(projectStore.configFile?.settings?.sortMode))

const tagCounts = computed(() => {
  const counts = new Map<string, number>()
  for (const file of projectStore.configFile.files ?? []) {
    for (const id of file.tagIds ?? []) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
})
const types = computed(() => fileTypesIn(projectStore.configFile.files ?? []))

const sortOpts: { id: SortMode; key: string }[] = [
  { id: 'user', key: 'filter.sortUser' },
  { id: 'name', key: 'filter.sortName' },
  { id: 'added', key: 'filter.sortAdded' },
  { id: 'duration', key: 'filter.sortDuration' },
  { id: 'size', key: 'filter.sortSize' },
]

function onRename(tag: SoundTag, e: Event) {
  const field = e.target as HTMLInputElement
  const name = field.value.trim()
  if (name && name !== tag.name) projectStore.updateTag(tag.id, { name })
  else field.value = tag.name
}

/** Enter finishes the name; leaving the field is what stores it. */
function blurUnlessComposing(e: KeyboardEvent) {
  if (!e.isComposing && e.keyCode !== 229) (e.target as HTMLElement).blur()
}

function onColor(id: string, color: string) {
  if (color) projectStore.updateTag(id, { color })
}

function addTag() {
  const name = newName.value.trim()
  if (!name) return
  projectStore.addTag(name, newColor.value)
  newName.value = ''
  const at = (TAG_COLORS as readonly string[]).indexOf(newColor.value)
  newColor.value = TAG_COLORS[(at + 1) % TAG_COLORS.length]!
}
</script>
