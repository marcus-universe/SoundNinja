/**
 * Connects the project store, the project session and the backend's progress
 * events to the activity store, and keeps the title of the main window in
 * step with the project. Started once, by the main window.
 */
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { watch } from 'vue'
import { useProjectStore } from '~/stores/project'
import { useProjectActivityStore } from '~/stores/projectActivity'
import { projectNameFromDbPath } from '~/utils/projects'
import { currentProjectOp, onCopyProgress, onProjectOp, onProjectPhase } from '~/utils/projectSession'
import { projectWindowTitle } from '~/utils/projectStatus'
import type { SaveProgressEvent } from '~/utils/saveProgress'

/** Title of the main window for the project that is open. */
export function currentWindowTitle(): string {
  const projectStore = useProjectStore()
  const path = projectStore.currentProjectPath
  return projectWindowTitle(path ? projectNameFromDbPath(path) : null, useProjectActivityStore().unsavedShown)
}

/** Starts listening. Returns the function that stops it again. */
export function startProjectActivity(): () => void {
  const projectStore = useProjectStore()
  const activity = useProjectActivityStore()
  let stopped = false
  const stops: Array<() => void> = [
    onProjectOp((kind) => activity.opChanged(kind)),
    onProjectPhase((phase) => activity.openProgressed(phase)),
    onCopyProgress((progress) => activity.copyProgressed(progress)),
    // `sync`: the save that went through is still the running operation,
    // and whoever asked for it has not been answered yet.
    watch(() => projectStore.savesDone, () => activity.saved(projectStore.lastSaveReport), { flush: 'sync' }),
    // Every project that becomes the open one, the same file read again
    // included.
    watch(() => projectStore._sessionId, (now, before) => activity.projectChanged(now, before), { flush: 'sync' }),
    watch(
      () => [projectStore.dirty, projectStore.autosave && !projectStore.saveConflict && !projectStore.saveError] as const,
      ([dirty, quiet]) => activity.unsavedChanged(dirty, quiet),
      { immediate: true, flush: 'sync' },
    ),
    watch(currentWindowTitle, (title) => {
      // The window manager shows it in the task bar and the window list;
      // the app's own title bar reads the same function.
      getCurrentWindow().setTitle(title).catch(() => {})
    }, { immediate: true }),
  ]
  // An operation that started before anyone listened (the project opened at
  // startup) is running already.
  const running = currentProjectOp()
  if (running) activity.opChanged(running)

  listen<SaveProgressEvent>('project_save_progress', (event) => {
    activity.saveProgressed(event?.payload, projectStore.currentProjectPath)
  }).then((unlisten) => {
    if (stopped) unlisten()
    else stops.push(unlisten)
  }).catch(() => {})

  return () => {
    stopped = true
    for (const stop of stops.splice(0)) stop()
  }
}
