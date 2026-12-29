<template>
  <div
    class="soundninja"
    :class="isMain ? 'flex_c_h flex_space_between' : 'soundninja--tool'"
  >
    <!-- Styled chrome for main + secondary (Record Editor / Theme Creator). -->
    <TitleBar v-if="!isRemote" />
    <RemoteChrome v-if="isRemote" />
    <Transition name="splash-fade">
      <Splash v-if="isMain && booting" :percent="splashPercent" :label="splashLabel" />
    </Transition>
    <LanguagePicker
      v-if="isMain && languagePickerOpen"
      :initial="languagePickerInitial"
      @done="onFirstLanguage"
    />
    <template v-if="isMain">
      <NavBar />
      <FilterPanel />
      <ErrorAlert />
      <!-- Lazy* keeps these panels out of the first paint; the inner v-if plus
           its transition stays intact because the wrapper latches on first use. -->
      <LazySettingsOverlay v-if="settingsEverOpened" />
      <LazyImportReview v-if="appStore.importReview" />
      <DropOverlay />
      <ContextMenu />
      <LazyGifPickerDialog v-if="appStore.gifPickerIndex != null" />
      <UpdateDialog ref="updateDialogRef" />
      <DialogField
        v-if="appStore.choicePrompt"
        :key="appStore.choicePromptId"
        :title="appStore.choicePrompt.title"
        @close="appStore.resolveChoice()"
      >
        <p class="dialog-text">{{ appStore.choicePrompt.message }}</p>
        <ul v-if="choiceHints.length" class="choice-hints">
          <li v-for="choice in choiceHints" :key="choice.id">
            <strong>{{ choice.label }}</strong> — {{ choice.hint }}
          </li>
        </ul>
        <div class="flex_c_h gap1 dialog-actions dialog-actions--wrap">
          <UIButton
            v-for="choice in appStore.choicePrompt.choices"
            :key="choice.id"
            :autofocus="choice.id === choiceFocusId"
            :variant="choice.danger ? 'danger' : 'default'"
            @click="appStore.resolveChoice(choice.id)"
          >{{ choice.label }}</UIButton>
        </div>
      </DialogField>
      <DialogField
        v-if="appStore.saveOptionsPrompt"
        :title="$t('saveOptions.title')"
        @close="appStore.resolveSaveOptions(null)"
      >
        <div class="save-options">
          <p class="save-options__intro">
            {{ appStore.saveOptionsPrompt.firstSave ? $t('saveOptions.firstSaveHint') : $t('saveOptions.hint') }}
          </p>
          <UICheckbox
            v-model="saveOptions.embedAudio"
            class="save-options__option"
            :class="{ 'is-on': saveOptions.embedAudio }"
          >
            <span class="save-options__text">
              <span class="save-options__label">{{ $t('saveOptions.embedAudio') }}</span>
              <span class="save-options__hint">{{ $t('saveOptions.embedAudioHint') }}</span>
            </span>
          </UICheckbox>
          <UICheckbox
            v-model="saveOptions.embedGifs"
            class="save-options__option"
            :class="{ 'is-on': saveOptions.embedGifs }"
          >
            <span class="save-options__text">
              <span class="save-options__label">{{ $t('saveOptions.embedGifs') }}</span>
              <span class="save-options__hint">{{ $t('saveOptions.embedGifsHint') }}</span>
            </span>
          </UICheckbox>
          <div class="save-options__actions">
            <UIButton @click="appStore.resolveSaveOptions(null)">{{ $t('dialog.cancel') }}</UIButton>
            <UIButton @click="appStore.resolveSaveOptions({ ...saveOptions })">{{ $t('dialog.save') }}</UIButton>
          </div>
        </div>
      </DialogField>
      <LazyRelinkDialog v-if="appStore.relinkActive" />
      <LazyDuplicatesDialog v-if="appStore.duplicatesActive" />
      <!-- At startup the splash screen stands for the project being opened. -->
      <ProjectProgress v-if="projectActivity.dialog && !booting" :dialog="projectActivity.dialog" />
    </template>
    <NuxtPage v-if="isMain" v-slot="{ Component }">
      <transition name="fade" mode="out-in">
        <component :is="Component" />
      </transition>
    </NuxtPage>
    <div v-else class="soundninja__tool-page">
      <div v-if="!toolReady" class="tool-loading flex_c_v align_c">
        <span class="saving-indicator__spinner" aria-hidden="true" />
        <span>{{ $t('common.loading') }}</span>
      </div>
      <NuxtPage v-slot="{ Component }">
        <transition name="fade" mode="out-in">
          <component :is="Component" @vue:mounted="toolReady = true" />
        </transition>
      </NuxtPage>
    </div>
  </div>
</template>

<script setup>
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useAppHotkeys } from '~/composables/useAppHotkeys'
import { useAppTheme } from '~/composables/useAppTheme'
import { useFolderSync } from '~/composables/useFolderSync'
import { useProjectBoot } from '~/composables/useProjectBoot'
import { RESOLVE_CONFLICT_EVENT } from '~/composables/useProjectStatus'
import { useRecordEditorBridge } from '~/composables/useRecordEditorBridge'
import { useRemoteControl } from '~/composables/useRemoteControl'
import { createSoundErrorGate, parseSoundError, soundErrorText } from '~/utils/audioAlerts'
import { guardWindowClose } from '~/utils/closeGuard'
import {
  defaultMeta, isProjectChanged, loadGifBlobsByIds, readProject,
  saveConfig, saveMeta, upsertGifBlob, withProjectDb,
} from '~/utils/db'
import { errorText } from '~/utils/errorText'
import { watchFileDrop } from '~/utils/fileDrop'
import { pickAudioFilesAndPresent, pickFoldersAndPresent } from '~/utils/importDrop'
import { resolveAppLocale } from '~/utils/locales'
import { applyPlatformEffects } from '~/utils/osName'
import { joinOsPath } from '~/utils/pathPortability'
import { initPerf } from '~/utils/perf'
import { startProjectActivity } from '~/utils/projectActivity'
import { askConvertToFolder, newProjectInFolderFlow, openProjectFlow, resolveSaveConflict, settleUnsavedChanges } from '~/utils/projectOpen'
import {
  listProjects,
  pickProjectFile,
  pickSaveProjectFile,
  projectNameFromDbPath,
  parentDir,
  safeProjectName,
} from '~/utils/projects'
import { isRemote, REMOTE_LOCALE_KEY } from '~/utils/runtime'
import {
  buildPortableExport,
  resolveImportedPaths,
  uniqueProjectFolderName,
} from '~/utils/soundboardZip'
import { createListen } from '~/utils/tauriEvents'
import { createTeardown } from '~/utils/teardown'
import { bootRemoteSession } from '~/utils/webuiHost'

const projectStore = useProjectStore()
const appStore = useAppStore()
const appSettings = useAppSettingsStore()
const { t, setLocale, locale } = useI18n()
// Screen readers pick their voice by it, and the browser its hyphenation and
// quotation marks. Every window follows the language it shows.
useHead({ htmlAttrs: { lang: () => locale.value } })

// Before the first paint: reduced effects on Linux ARM.
applyPlatformEffects()

/**
 * Everything registered outside Vue's own bookkeeping (Tauri event handles,
 * watchers created after an `await`, timers). The root component only unmounts
 * when the window goes away, but leaving these dangling kept handlers alive
 * across window recreation.
 */
const teardown = createTeardown()
const listen = createListen(teardown)

// The parts of the main window that have a file of their own. Created here,
// during setup; each is started from `onMounted` once its turn has come.
const { applyProjectTheme, listenToThemeCreator } = useAppTheme()
const { openStartupProject } = useProjectBoot()
const folderSync = useFolderSync()
const midi = useMidi()
const { listenToRecordEditor } = useRecordEditorBridge()
const remoteControl = useRemoteControl()
// Arrow keys, F6 and a game controller move the focus (see useFocusNav).
useFocusNav()
const hotkeys = useAppHotkeys({
  save: () => { void handleMenuSave() },
  saveAs: () => { void handleMenuSaveAs() },
})

/** What to show for something thrown, see `errorText`. */
function describeError(e) {
  return errorText(e, t('common.unknownError'))
}

const updateDialogRef = ref(null)
// Latches on the first open so the settings chunk is fetched once and the
// overlay's own enter/leave transition keeps working afterwards.
const settingsEverOpened = ref(false)
watch(() => appStore.activeOverlay, (val) => {
  if (val === 'settings') settingsEverOpened.value = true
})
/** What happens to the project right now; shown by the status button and the progress dialog. */
const projectActivity = useProjectActivityStore()

// Secondary windows (e.g. the Theme Creator) reuse the same SPA bundle. Only the
// main window owns the project/menu lifecycle; others just render their page.
const isMain = ref(true)
const toolReady = ref(false)
const booting = ref(true)
const splashPercent = ref(8)
const splashLabel = ref('')
const languagePickerOpen = ref(false)
const languagePickerInitial = ref('en')
let languagePickerResolve = null
if (import.meta.client) {
  try { isMain.value = getCurrentWindow().label === 'main' } catch { /* non-tauri */ }
  if (!isMain.value) {
    // Fallback if page mount event is missed.
    setTimeout(() => { toolReady.value = true }, 800)
  }
}

// ── Menu handlers ─────────────────────────────────────────────────────────────
// Dialog state for "what goes into the project file".
const saveOptions = reactive({ embedAudio: false, embedGifs: true })
watch(() => appStore.saveOptionsPrompt, (prompt) => {
  if (!prompt) return
  saveOptions.embedAudio = !!prompt.embedAudio
  saveOptions.embedGifs = !!prompt.embedGifs
})

const choiceHints = computed(() => (appStore.choicePrompt?.choices ?? []).filter((c) => c.hint))
/** The answer that has the focus when the question opens: the first that loses nothing. */
const choiceFocusId = computed(() => {
  const prompt = appStore.choicePrompt
  return prompt?.choices.find((c) => !c.danger)?.id ?? prompt?.cancelId
})

/**
 * Runs a save the user asked for and reports how it went. `blocking`: the
 * user waits for it in a dialog; otherwise the status button shows it.
 */
async function saveAndReport(work, { blocking = false } = {}) {
  try {
    await projectActivity.manualSave(work, { blocking })
    return true
  } catch (e) {
    console.error('Failed to save project', e)
    // The file changed underneath: the store counts the refusal and the
    // question about it (overwrite, copy, reload) is asked from there.
    if (!isProjectChanged(e)) {
      appStore.setErrorActive(`${t('common.failedSaveProject')}\n\n${describeError(e)}`)
    }
    return false
  }
}

async function persistOrReport() {
  return saveAndReport(() => projectStore.persistNow({ progress: true }))
}

/** After a manual save: say so if audio meant to be stored in the project was missing. */
function reportSaveIssues() {
  const missing = projectStore.lastSaveReport?.missingAudio ?? []
  if (!missing.length) return
  const shown = missing.slice(0, 8).join('\n')
  const more = missing.length > 8 ? '\n…' : ''
  appStore.setErrorActive(`${t('saveOptions.embedMissing', { count: missing.length })}\n\n${shown}${more}`)
}

function currentSaveOptions() {
  const meta = projectStore.projectMeta ?? defaultMeta()
  return { embedAudio: !!meta.embedAudio, embedGifs: meta.embedGifs !== false }
}

/** A new project is a folder the user picks: the project file, its sounds and its images live there. */
async function handleMenuNewProject() {
  try {
    if (await newProjectInFolderFlow(appSettings.projectsPath)) await applyProjectTheme()
  } catch (e) {
    console.error('Failed to create project', e)
    appStore.setErrorActive(`${t('common.failedCreateProject')}\n\n${describeError(e)}`)
  }
}

async function handleMenuOpenProject() {
  const dbPath = await pickProjectFile()
  if (!dbPath) return
  try {
    if (await openProjectFlow(dbPath)) await applyProjectTheme()
  } catch (e) {
    console.error('Failed to open project', e)
    appStore.setErrorActive(`${t('common.failedOpenProject')}\n\n${describeError(e)}`)
  }
}

/** A project picked from "Open recent". One that is gone is taken off the list. */
async function handleMenuOpenRecent(path) {
  if (!path || typeof path !== 'string') return
  const stillExists = await invoke('path_exists_abs', { path })
  if (!stillExists) {
    await appSettings.removeRecentProject(path)
    appStore.setErrorActive(t('common.projectGone'))
    return
  }
  try {
    if (await openProjectFlow(path)) await applyProjectTheme()
  } catch (err) {
    console.error('Failed to open project', err)
    appStore.setErrorActive(`${t('common.failedOpenProject')}\n\n${describeError(err)}`)
  }
}

async function handleMenuSave() {
  // First save of a project: choose what the file should contain.
  if (!projectStore.projectMeta?.saveOptionsSet) {
    const picked = await appStore.askSaveOptions(currentSaveOptions(), true)
    if (!picked) return
    projectStore.setSaveOptions(picked)
  }
  if (await persistOrReport()) reportSaveIssues()
}

async function handleMenuSaveAs() {
  // A folder project has nothing to choose: sounds and images are files
  // next to it, and Save As copies them into the folder of the new file.
  const picked = projectStore.folderRoot ? undefined : await appStore.askSaveOptions(currentSaveOptions(), false)
  if (picked === null) return
  const dbPath = await pickSaveProjectFile()
  if (!dbPath) return
  const saved = await saveAndReport(async () => {
    await projectStore.saveAs(dbPath, picked, { progress: true })
    await appSettings.touchRecent(dbPath, projectNameFromDbPath(dbPath))
  }, { blocking: true })
  if (saved) reportSaveIssues()
}

/** Makes a folder project of the open project, in its own folder or as a copy in another. */
async function handleMenuConvertToFolder() {
  const picked = await askConvertToFolder()
  if (!picked) return
  try {
    await projectActivity.manualSave(async () => {
      await projectStore.saveAs(picked.target, undefined, { progress: true, toFolder: { link: picked.link } })
      await appSettings.touchRecent(picked.target, projectNameFromDbPath(picked.target))
    }, { blocking: true })
  } catch (e) {
    console.error('Failed to convert the project', e)
    // The file changed underneath: the store asks about that itself.
    if (!isProjectChanged(e)) {
      appStore.setErrorActive(`${t('common.failedConvertProject')}\n\n${describeError(e)}`)
    }
  }
}

async function handleMenuImportAudio() {
  await pickAudioFilesAndPresent()
}

async function handleMenuExportSoundboard() {
  const zipPath = await saveDialog({
    title: t('soundboard.exportTitle'),
    filters: [{ name: t('native.filterArchive'), extensions: ['zip'] }],
    defaultPath: `${projectNameFromDbPath(projectStore.currentProjectPath || 'soundboard')}.zip`,
  })
  if (!zipPath) return
  const unlisten = await listen('soundboard_export_progress', (e) => {
    projectActivity.transferProgressed(e?.payload?.percent)
  })
  // Only now: from here on the `finally` below takes the dialog down again.
  projectActivity.beginTransfer(t('soundboard.exportTitle'), t('soundboard.exporting'))
  let tempDir = null
  const livePath = projectStore.currentProjectPath
  try {
    // The export is built from the board in memory; nothing has to be saved
    // first (with autosave off that would silently commit unsaved changes).
    const { portable, entries } = buildPortableExport(projectStore.configFile)
    tempDir = await invoke('make_temp_dir')
    const tempDb = joinOsPath(tempDir, 'project.sninja')
    const gifIds = [...new Set(portable.files.map((f) => f.gifId).filter(Boolean))]
    let blobs = []
    if (livePath && gifIds.length) {
      blobs = await readProject(livePath, (d) => loadGifBlobsByIds(d, gifIds))
    }
    // An exported board always carries its images, wherever this project keeps them.
    await withProjectDb(tempDb, async (d) => {
      await saveConfig(d, portable, portable.files.length ? undefined : { allowEmpty: true })
      await saveMeta(d, { ...defaultMeta(), embedGifs: true, saveOptionsSet: true })
      for (const row of blobs) await upsertGifBlob(d, row)
    }, { embedGifs: true })
    const allEntries = [{ src: tempDb, destRel: 'project.sninja' }, ...entries]
    await invoke('export_soundboard_zip', { zipPath, entries: allEntries })
  } catch (e) {
    console.error('Export soundboard failed', e)
    appStore.setErrorActive(`${t('soundboard.exportFailed')}\n\n${describeError(e)}`)
  } finally {
    unlisten()
    projectActivity.endTransfer()
    if (tempDir) {
      try { await invoke('delete_dir_abs', { path: tempDir }) } catch { /* ignore */ }
    }
  }
}

async function handleMenuImportSoundboard() {
  if (!(await settleUnsavedChanges())) return

  const selected = await openDialog({
    title: t('soundboard.importTitle'),
    filters: [{ name: t('native.filterArchive'), extensions: ['zip'] }],
    multiple: false,
  })
  const zipPath = Array.isArray(selected) ? selected[0] : selected
  if (!zipPath) return

  const unlisten = await listen('soundboard_import_progress', (e) => {
    projectActivity.transferProgressed(e?.payload?.percent)
  })
  projectActivity.beginTransfer(t('soundboard.importTitle'), t('soundboard.importing'))
  try {
    const zipBase = String(zipPath).replace(/^.*[\\/]/, '').replace(/\.zip$/i, '')
    const existing = await listProjects(appSettings.projectsPath)
    const names = new Set(existing.map((p) => safeProjectName(p.name).toLowerCase()))
    const folder = uniqueProjectFolderName(names, zipBase || t('common.newProject'))
    const destDir = joinOsPath(appSettings.projectsPath, folder)
    const dbPath = await invoke('import_soundboard_zip', { zipPath, destDir })
    // Sounds in the archive are stored relative to project.sninja; opening
    // resolves them against the folder the ZIP was unpacked to.
    if (!(await openProjectFlow(dbPath, { settleUnsaved: false }))) return
    const opened = projectStore.currentProjectPath || dbPath
    resolveImportedPaths(projectStore.configFile, parentDir(opened))
    await projectStore.persistNow()
    await projectStore.validateSoundPaths()
    if (projectStore.missingPaths.length) appStore.setRelinkActive(true)
    await applyProjectTheme()
    await hotkeys.syncGlobalSoundHotkeys()
  } catch (e) {
    console.error('Import soundboard failed', e)
    appStore.setErrorActive(`${t('soundboard.importFailed')}\n\n${describeError(e)}`)
  } finally {
    unlisten()
    projectActivity.endTransfer()
  }
}

// A project brings its theme along.
watch(
  () => projectStore.currentProjectPath,
  async (path, prev) => {
    if (!isMain.value || !path || path === prev) return
    await applyProjectTheme()
  },
)

async function applyBootLocale(code) {
  const next = resolveAppLocale(code)
  await setLocale(next)
  await appSettings.setLocale(next)
  invoke('rebuild_menu', { lang: next }).catch(() => {})
}

function onFirstLanguage(code) {
  languagePickerOpen.value = false
  const resolve = languagePickerResolve
  languagePickerResolve = null
  if (resolve) resolve(code)
}

function waitForLanguagePick(initial) {
  languagePickerInitial.value = initial
  languagePickerOpen.value = true
  return new Promise((resolve) => {
    languagePickerResolve = resolve
  })
}

// ── Start ─────────────────────────────────────────────────────────────────────

/** The web UI in a browser: it has no settings or project of its own, the desktop sends both. */
async function startRemoteUi() {
  splashLabel.value = t('remoteUi.connecting')
  const savedLocale = localStorage.getItem(REMOTE_LOCALE_KEY)
  if (savedLocale) {
    try { await setLocale(savedLocale) } catch { /* unknown code */ }
  }
  bootRemoteSession({
    setLocale: (code) => setLocale(code),
    onReady: () => { booting.value = false },
  })
  settingsEverOpened.value = true
}

/**
 * Record Editor, Theme Creator, Now Playing: language and window chrome only.
 * Not `set_window_chrome`: changing decorations recreates the window on
 * Windows. What these windows need of the project reaches them as events.
 */
async function startToolWindow() {
  if (appSettings.locale) setLocale(appSettings.locale)
  appSettings.applyNavbarSide()
  await appSettings.applyChromeCss()
}

/** The language the user chose; on a first start the installer's, else the user is asked. */
async function startLanguage() {
  if (appSettings.locale) {
    await applyBootLocale(appSettings.locale)
    return
  }
  let installed = null
  try { installed = await invoke('read_install_language') } catch { /* ignore */ }
  const guessed = resolveAppLocale(installed || (typeof navigator !== 'undefined' ? navigator.language : 'en'))
  await applyBootLocale(installed ? guessed : await waitForLanguagePick(guessed))
}

/** Fonts, project and theme, each step named on the splash screen. */
async function startProject() {
  projectStore.setAutosave(appSettings.autosave, appSettings.autosaveIntervalSec)
  splashLabel.value = t('splash.fonts')
  splashPercent.value = 48
  // Register any uploaded custom fonts so themed fonts render everywhere.
  loadCustomFonts(appSettings.fontsPath).catch(() => {})
  splashLabel.value = t('splash.project')
  splashPercent.value = 68
  try {
    await openStartupProject()
  } catch (e) {
    console.error('Failed to bootstrap project', e)
    appStore.setErrorActive(`${t('common.failedOpenProject')}\n\n${describeError(e)}`)
  }
  // One-time: pull audio device/volume prefs out of the project into app-config.db.
  await appSettings.migrateAudioFromProject(projectStore.configFile?.settings)
  splashLabel.value = t('splash.theme')
  splashPercent.value = 88
  await applyProjectTheme()
  splashLabel.value = t('splash.ready')
  splashPercent.value = 100
  setTimeout(() => { booting.value = false }, 280)
}

/**
 * The menu only reports what was picked. The native menu and the one in the
 * HTML title bar emit the same events, so both end here.
 */
function listenToMenu() {
  listen('menu_open_settings', () => appStore.setActiveOverlay('settings'))
  listen('menu_open_about', () => appStore.openSettingsTab('about'))
  listen('menu_check_updates', () => {
    updateDialogRef.value?.checkManual?.()
  })
  listen('menu_undo', () => hotkeys.runOnce(() => projectStore.undo()))
  listen('menu_redo', () => hotkeys.runOnce(() => projectStore.redo()))
  listen('menu_new_project', handleMenuNewProject)
  listen('menu_open_project', handleMenuOpenProject)
  listen('menu_open_recent', (e) => handleMenuOpenRecent(e?.payload))
  listen('menu_save', handleMenuSave)
  listen('menu_save_as', handleMenuSaveAs)
  listen('menu_convert_to_folder', handleMenuConvertToFolder)
  listen('menu_find_duplicates', () => { appStore.duplicatesActive = true })
  listen('menu_import_audio', handleMenuImportAudio)
  listen('menu_import_folders', () => { pickFoldersAndPresent() })
  listen('menu_export_soundboard', handleMenuExportSoundboard)
  listen('menu_import_soundboard', handleMenuImportSoundboard)
  listen('menu_select_project', () => appStore.setSelectProjectActive(true))
  const openFolder = (path) => {
    invoke('open_folder_abs', { path }).catch((e) => {
      appStore.setErrorActive(`${t('common.failedOpenFolder')}\n\n${describeError(e)}`)
    })
  }
  listen('menu_open_themes_folder', () => openFolder(appSettings.themesPath))
  listen('menu_open_projects_folder', () => openFolder(appSettings.projectsPath))
}

/**
 * The output device went away or cannot be opened. Without a word about it,
 * a sound button that lights up and goes out again looks like a bug.
 */
function listenToSoundErrors() {
  const worthTelling = createSoundErrorGate()
  listen('sound_error', (e) => {
    const error = parseSoundError(e?.payload)
    // A dialog that is already up (a failed save, say) is not replaced.
    if (!error || appStore.ErrorActive || !worthTelling(error)) return
    appStore.setErrorActive(soundErrorText(error, t))
  })
}

/**
 * Follows the autosave settings and brings up what a save in the background
 * ran into. These watchers start after an `await`, so Vue no longer binds
 * them to this component and their stop handles are collected by hand.
 */
function watchSaves() {
  teardown.add(watch(
    () => [appSettings.autosave, appSettings.autosaveIntervalSec],
    () => { projectStore.setAutosave(appSettings.autosave, appSettings.autosaveIntervalSec) },
  ))
  // A background save that failed must not go unnoticed.
  teardown.add(watch(
    () => projectStore.saveError,
    (message) => {
      if (message) appStore.setErrorActive(`${t('common.failedSaveProject')}\n\n${message}`)
    },
  ))
  // A save refused because the file was changed elsewhere: ask what to do.
  // Every refusal asks, also the next Save after the question was put off.
  const askAboutConflict = async () => {
    if (await resolveSaveConflict()) await applyProjectTheme()
  }
  teardown.add(watch(() => projectStore.conflictCount, askAboutConflict))
  // The status button stays on "changed elsewhere" for as long as the
  // question is open, and a click on it puts the question again.
  const askAgain = () => { if (projectStore.saveConflict) void askAboutConflict() }
  window.addEventListener(RESOLVE_CONFLICT_EVENT, askAgain)
  teardown.add(() => window.removeEventListener(RESOLVE_CONFLICT_EVENT, askAgain))
  // Both can already have happened while the project was opened at startup,
  // before anything was watching.
  if (projectStore.saveError) {
    appStore.setErrorActive(`${t('common.failedSaveProject')}\n\n${projectStore.saveError}`)
  }
  if (projectStore.saveConflict) void askAboutConflict()
}

onMounted(async () => {
  if (isRemote) {
    await startRemoteUi()
    return
  }
  splashLabel.value = t('splash.settings')
  splashPercent.value = 12
  await appSettings.load()
  splashPercent.value = 28

  // Another window changed the title bar or navbar settings.
  await listen('sn:chrome-changed', (e) => {
    const payload = e?.payload
    if (!payload || typeof payload !== 'object') return
    appSettings.applyChromeFromEvent(payload)
  })

  if (!isMain.value) {
    await startToolWindow()
    return
  }

  // From here on every save and open is followed, the project opened below
  // included.
  teardown.add(startProjectActivity())
  await startLanguage()
  await startProject()
  // Developer diagnostics; does nothing unless started with SN_PERF / SN_PERF_SELFTEST.
  void initPerf()

  // Fetch the settings chunk once the board is up. Opening settings is then
  // instant, and first paint never waited for it.
  const whenIdle = window.requestIdleCallback ?? ((cb) => setTimeout(cb, 1500))
  whenIdle(() => { settingsEverOpened.value = true })

  // The board is up. Everything below connects it to the rest: menu, backend,
  // other windows, the network. The order is the order things may depend on
  // each other; none of it is needed for the first paint.
  listenToMenu()
  listenToSoundErrors()
  watchFileDrop(teardown)
  await hotkeys.start(teardown, listen)
  watchSaves()
  await remoteControl.start(teardown, listen)
  await folderSync.start(teardown, listen)
  void midi.start(teardown, listen)
  guardWindowClose(teardown)
  listenToThemeCreator(listen)
  listenToRecordEditor(listen)

  // Optional silent update check after startup settles (popup only if update exists).
  if (appSettings.checkUpdatesOnStart !== false) {
    setTimeout(() => {
      updateDialogRef.value?.checkOnStart?.()
    }, 2500)
  }
})

onUnmounted(() => teardown.run())
</script>

