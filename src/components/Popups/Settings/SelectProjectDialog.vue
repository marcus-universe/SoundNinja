<template>
  <Transition name="overlay-fade">
    <ModalBase
      v-if="appStore.selectProjectActive"
      class="project-overlay"
      :labelledby="titleId"
      @close="closeDialog"
    >
      <div class="project-dialog">
        <div class="project-dialog__header">
          <h1 :id="titleId">{{ $t('project.title') }}</h1>
          <DialogCloseButton :title="$t('settings.close')" @close="closeDialog" />
        </div>

        <div class="project-dialog__body" data-dialog-content>
          <div v-if="projects.length === 0" class="project-dialog__empty">{{ $t('project.noRecent') }}</div>
          <ul v-else class="project-list">
            <li
              v-for="proj in projects"
              :key="proj.dbPath"
              class="project-list__item"
              :class="{ active: projectStore.currentProjectPath === proj.dbPath }"
            >
              <button
                type="button"
                class="project-list__open"
                :aria-current="projectStore.currentProjectPath === proj.dbPath ? 'true' : undefined"
                @click="selectProject(proj)"
              >
                <span class="project-list__name">{{ proj.name }}</span>
                <span v-if="projectStore.currentProjectPath === proj.dbPath" class="project-list__check" aria-hidden="true">✓</span>
              </button>
              <button
                type="button"
                class="project-list__remove"
                :title="$t('project.removeRecent')"
                :aria-label="$t('project.removeRecent')"
                @click.stop="removeFromRecent(proj)"
              >
                <Icons icon="delete" custom-class="dialog-close project-list__remove-icon" />
              </button>
            </li>
          </ul>
        </div>

        <p v-if="errorMessage" class="project-dialog__error">{{ errorMessage }}</p>

        <div class="project-dialog__footer" data-dialog-content>
          <div class="new-project-row">
            <button type="button" class="settings-btn" @click="openExisting">{{ $t('project.openExisting') }}</button>
            <button type="button" class="settings-btn" @click="createInFolder">{{ $t('project.newInFolder') }}</button>
            <button
              v-if="projectStore.missingPaths?.length"
              type="button"
              class="settings-btn"
              @click="appStore.setRelinkActive(true)"
            >{{ $t('relink.title') }}</button>
          </div>
          <div class="new-project-row">
            <input
              v-model="newProjectName"
              type="text"
              class="new-project-input settings-input"
              :placeholder="$t('project.newPlaceholder')"
              @keyup.enter="createProject"
            >
            <button
              type="button"
              class="settings-btn settings-btn--primary"
              :disabled="!newProjectName.trim()"
              @click="createProject"
            >
              {{ $t('project.create') }}
            </button>
          </div>
        </div>
      </div>
    </ModalBase>
  </Transition>
</template>

<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import {
  createProjectFolder,
  projectDbPath,
  pickProjectFile,
  type ProjectInfo,
} from '~/utils/projects'
import { newProjectInFolderFlow, openProjectFlow } from '~/utils/projectOpen'

const { t } = useI18n()

const titleId = useId()
const appStore = useAppStore()
const projectStore = useProjectStore()
const appSettings = useAppSettingsStore()

const newProjectName = ref('')
const errorMessage = ref('')

const projects = computed(() => appSettings.recentProjects ?? [])

function closeDialog() {
  errorMessage.value = ''
  newProjectName.value = ''
  appStore.setSelectProjectActive(false)
}

async function refreshList() {
  try {
    await appSettings.refreshRecents()
    errorMessage.value = ''
  } catch (e) {
    console.error('Failed to load recent projects', e)
    errorMessage.value = String(e)
  }
}

async function selectProject(proj: ProjectInfo) {
  try {
    const stillExists = await invoke('path_exists_abs', { path: proj.dbPath })
    if (!stillExists) {
      await appSettings.removeRecentProject(proj.dbPath)
      return
    }
    if (await openProjectFlow(proj.dbPath)) closeDialog()
  } catch (e) {
    console.error('Failed to load project', e)
    errorMessage.value = String(e)
  }
}

async function removeFromRecent(proj: ProjectInfo) {
  try {
    await appSettings.removeRecentProject(proj.dbPath)
    errorMessage.value = ''
  } catch (e) {
    console.error('Failed to remove recent project', e)
    errorMessage.value = String(e)
  }
}

async function openExisting() {
  const dbPath = await pickProjectFile()
  if (!dbPath) return
  try {
    if (await openProjectFlow(dbPath)) closeDialog()
  } catch (e) {
    console.error('Failed to open project', e)
    errorMessage.value = String(e)
  }
}

/** A new project in a folder the user picks, which may hold sounds already. */
async function createInFolder() {
  try {
    if (await newProjectInFolderFlow(appSettings.projectsPath)) closeDialog()
  } catch (e) {
    console.error('Failed to create project', e)
    errorMessage.value = String(e)
  }
}

async function createProject() {
  const name = newProjectName.value.trim()
  if (!name) return
  try {
    const dbPath = projectDbPath(appSettings.projectsPath, name)
    const alreadyExists = await invoke<boolean>('path_exists_abs', { path: dbPath })
    if (alreadyExists) {
      errorMessage.value = t('project.duplicateNameError')
      return
    }
    const createdPath = await createProjectFolder(appSettings.projectsPath, name)
    if (!(await openProjectFlow(createdPath, { create: true, folder: true }))) return
    errorMessage.value = ''
    newProjectName.value = ''
    closeDialog()
  } catch (e) {
    console.error('Failed to create project', e)
    errorMessage.value = String(e)
  }
}

watch(
  () => appStore.selectProjectActive,
  (active) => {
    if (active) refreshList()
  },
  { immediate: true }
)
</script>
