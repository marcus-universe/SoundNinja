<!--
  Asks where the folder of a project goes that is a single file so far, and
  whether its sounds are copied there or linked. The answer goes back through
  `appStore.resolveProjectFolder`; nothing is written here.
-->
<template>
  <DialogField :title="$t('projectFolder.title')" @close="cancel">
    <form class="project-folder" @submit.prevent="accept">
      <p class="project-folder__intro">{{ $t('projectFolder.message') }}</p>

      <div class="project-folder__field">
        <label :for="`${uid}-name`" class="project-folder__label">{{ $t('projectFolder.name') }}</label>
        <input
          :id="`${uid}-name`"
          v-model="name"
          type="text"
          class="settings-input project-folder__name"
          autocomplete="off"
          spellcheck="false"
          :aria-invalid="problem ? 'true' : undefined"
          :aria-describedby="`${uid}-target`"
        >
      </div>
      <div class="project-folder__place">
        <span :id="`${uid}-target`" class="project-folder__path" :title="root">{{ root }}</span>
        <UIButton type="button" @click="changePlace">{{ $t('projectFolder.change') }}</UIButton>
      </div>

      <fieldset class="project-folder__how">
        <legend class="project-folder__label">{{ $t('projectFolder.sounds') }}</legend>
        <label class="project-folder__option" :class="{ 'is-on': !link }">
          <input v-model="link" type="radio" :name="`${uid}-how`" :value="false">
          <span class="project-folder__text">
            <span>{{ $t('projectFolder.copy') }}</span>
            <span class="project-folder__hint">{{ copyHint }}</span>
          </span>
        </label>
        <label class="project-folder__option" :class="{ 'is-on': link }">
          <input v-model="link" type="radio" :name="`${uid}-how`" :value="true">
          <span class="project-folder__text">
            <span>{{ $t('projectFolder.link') }}</span>
            <span class="project-folder__hint">{{ $t('projectFolder.linkHint') }}</span>
          </span>
        </label>
      </fieldset>

      <p v-if="estimate?.missing" class="project-folder__note">
        {{ $t('projectFolder.missing', { count: estimate.missing }) }}
      </p>
      <p class="project-folder__problem" role="alert">{{ problem }}</p>

      <div class="project-folder__actions">
        <UIButton type="button" @click="cancel">{{ $t('dialog.cancel') }}</UIButton>
        <UIButton type="submit" :disabled="!ready">{{ $t('projectFolder.create') }}</UIButton>
      </div>
    </form>
  </DialogField>
</template>

<script setup lang="ts">
import type { FolderPrompt } from '~/stores/app'
import { folderName } from '~/utils/folderLayout'
import { formatBytes } from '~/utils/formatBytes'
import { joinOsPath } from '~/utils/pathPortability'
import { estimateFolder, type FolderEstimate } from '~/utils/projectFolder'
import { pickProjectFolder } from '~/utils/projects'

const props = defineProps<{ prompt: FolderPrompt }>()

const appStore = useAppStore()
const { t, locale } = useI18n()
const uid = useId()

const dir = ref(props.prompt.dir)
const name = ref(props.prompt.name)
const link = ref(false)
const estimate = ref<FolderEstimate | null>(null)
const failed = ref('')
/** The folder `estimate` is about. */
const looked = ref('')

const folder = computed(() => (name.value.trim() ? folderName(name.value, '') : ''))
const root = computed(() => (folder.value ? joinOsPath(dir.value, folder.value) : dir.value))

let run = 0
let timer: ReturnType<typeof setTimeout> | null = null
async function look() {
  const mine = ++run
  const target = root.value
  if (!folder.value) return
  try {
    const seen = await estimateFolder(target, props.prompt.needs.paths)
    if (mine !== run) return
    estimate.value = seen
    looked.value = target
    failed.value = ''
  } catch (e) {
    if (mine === run) failed.value = e instanceof Error ? e.message : String(e)
  }
}
// Not at every key: the sounds may be on a slow disk.
watch(root, () => {
  if (timer) clearTimeout(timer)
  timer = setTimeout(look, 150)
})
onMounted(look)
onUnmounted(() => {
  run++
  if (timer) clearTimeout(timer)
})

/** Room the folder takes: the file and what is inside it are needed either way. */
const needed = computed(() => props.prompt.needs.extraBytes + (link.value ? 0 : estimate.value?.bytes ?? 0))

const copyHint = computed(() => {
  const seen = estimate.value
  if (!seen) return t('projectFolder.copyHint')
  return t('projectFolder.copyHintSize', {
    count: seen.files + props.prompt.needs.embedded,
    size: formatBytes(props.prompt.needs.extraBytes + seen.bytes, locale.value),
  })
})

const problem = computed(() => {
  if (!folder.value) return t('projectFolder.nameEmpty')
  if (failed.value) return failed.value
  const seen = estimate.value
  if (!seen || looked.value !== root.value) return ''
  if (seen.taken) return t('projectFolder.taken')
  if (!seen.writable) return t('projectFolder.notWritable')
  if (seen.freeBytes != null && seen.freeBytes < needed.value) {
    return t('projectFolder.noSpace', {
      needed: formatBytes(needed.value, locale.value),
      free: formatBytes(seen.freeBytes, locale.value),
    })
  }
  return ''
})

const ready = computed(() => !!estimate.value && looked.value === root.value && !problem.value)

async function changePlace() {
  const picked = await pickProjectFolder(dir.value, t('native.projectFolderPlace'))
  if (picked) dir.value = picked
}

function accept() {
  if (!ready.value) return
  appStore.resolveProjectFolder({ target: joinOsPath(root.value, 'project.sninja'), link: link.value })
}

function cancel() {
  appStore.resolveProjectFolder(null)
}
</script>
