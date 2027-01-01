<!-- Where clips go on the board: a tab and a group in it, either of them new if wanted. -->
<template>
  <form class="rec-import" novalidate :aria-label="$t('recordEditor.importTarget')" @submit.prevent="submit">
    <div class="rec-import__fields">
      <Field class="rec-field">
        <FieldLabel>{{ $t('recordEditor.importTab') }}</FieldLabel>
        <Select :value="choice.tab" :items="tabItems" :disabled="busy" @value-change="pickTab">
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="item in tabs" :key="item.value" :value="item.value">
              {{ item.label }}<SelectItemIndicator />
            </SelectItem>
            <SelectSeparator />
            <SelectItem :value="NEW">{{ $t('recordEditor.newTab') }}<SelectItemIndicator /></SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <div v-if="choice.tab === NEW" class="rec-field">
        <label :for="tabNameId">{{ $t('recordEditor.newTabName') }}</label>
        <input
          :id="tabNameId"
          ref="tabName"
          v-model="choice.newTab"
          class="rec-input"
          type="text"
          autocomplete="off"
          :aria-invalid="wrong || undefined"
          :aria-describedby="wrong ? problemId : undefined"
          @blur="checked = checked || !!choice.newTab"
        >
      </div>

      <Field class="rec-field">
        <FieldLabel>{{ $t('recordEditor.importGroup') }}</FieldLabel>
        <Select :value="choice.group" :items="groupItems" :disabled="busy" @value-change="pickGroup">
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem :value="NO_GROUP">{{ $t('contextMenu.noGroup') }}<SelectItemIndicator /></SelectItem>
            <SelectItem v-for="item in groups" :key="item.value" :value="item.value">
              {{ item.label }}<SelectItemIndicator />
            </SelectItem>
            <SelectSeparator />
            <SelectItem :value="NEW">{{ $t('recordEditor.newGroup') }}<SelectItemIndicator /></SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <div v-if="choice.group === NEW" class="rec-field">
        <label :for="groupNameId">{{ $t('recordEditor.newGroupName') }}</label>
        <input :id="groupNameId" ref="groupName" v-model="choice.newGroup" class="rec-input" type="text" autocomplete="off">
      </div>

      <button class="rec-btn rec-btn--primary rec-import__go" type="submit" :disabled="busy || !count">
        {{ $t('recordEditor.import') }}<template v-if="count"> ({{ count }})</template>
      </button>
    </div>
    <p v-if="wrong" :id="problemId" class="rec-warning" role="alert">{{ $t('recordEditor.tabNameMissing') }}</p>
  </form>
</template>

<script setup lang="ts">
import type { Ref } from 'vue'
import { Field, FieldLabel } from '@ui-sdk/vue/field'
import {
  Select, SelectContent, SelectItem, SelectItemIndicator, SelectSeparator, SelectTrigger, SelectValue,
} from '@ui-sdk/vue/select'
import { NEW, NO_GROUP, groupsToChoose, settleChoice, tabNameTaken, type ImportChoice, type RecordContext } from '~/utils/recordImport'

const props = defineProps<{
  context: RecordContext
  /** How many clips go along. */
  count: number
  busy: boolean
}>()
const emit = defineEmits<{ submit: [] }>()
const choice = defineModel<ImportChoice>({ required: true })

const { t } = useI18n()
const tabNameId = useId()
const groupNameId = useId()
const problemId = useId()
const tabName = ref<HTMLInputElement | null>(null)
const groupName = ref<HTMLInputElement | null>(null)

interface Item { value: string; label: string }

const tabs = computed<Item[]>(() => props.context.tabs.map(({ name }) => {
  const label = name === 'All' ? t('tabs.all') : name
  return { value: name, label: name === props.context.currentTab ? t('recordEditor.currentTabNamed', { name: label }) : label }
}))
const groups = computed<Item[]>(() => groupsToChoose(choice.value, props.context.tabs)
  .map(({ id, name }) => ({ value: id, label: name || t('contextMenu.untitledGroup') })))

// The list is in the page only while it is open; these tell the closed
// control what to call its value.
const tabItems = computed<Item[]>(() => [...tabs.value, { value: NEW, label: t('recordEditor.newTab') }])
const groupItems = computed<Item[]>(() => [
  { value: NO_GROUP, label: t('contextMenu.noGroup') }, ...groups.value, { value: NEW, label: t('recordEditor.newGroup') },
])

// The name is found wrong once the field was left or the form sent, not
// while the first letters are typed.
const checked = ref(false)
const wrong = computed(() => checked.value && choice.value.tab === NEW && tabNameTaken(choice.value.newTab))

/** Whoever presses "New…" in a list types the name next. */
async function nameNext(field: Ref<HTMLInputElement | null>, { reason }: { reason: string }) {
  if (reason !== 'item-press') return
  await nextTick()
  field.value?.focus()
}

function pickTab(tab: unknown, details: { reason: string }) {
  if (typeof tab !== 'string') return
  checked.value = false
  choice.value = settleChoice({ ...choice.value, tab }, props.context)
  if (tab === NEW) nameNext(tabName, details)
}

function pickGroup(group: unknown, details: { reason: string }) {
  if (typeof group !== 'string') return
  choice.value = { ...choice.value, group }
  if (group === NEW) nameNext(groupName, details)
}

// A new tab with the name of an existing one is that one: a group of another
// tab cannot stay chosen.
watch(() => choice.value.newTab, () => { choice.value = settleChoice(choice.value, props.context) })

function submit() {
  checked.value = true
  if (wrong.value) tabName.value?.focus()
  else emit('submit')
}
</script>
