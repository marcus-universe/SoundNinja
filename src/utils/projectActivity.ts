/**
 * Connects the project store, the project session and the backend's progress
 * events to the activity store, and keeps the title of the main window in
 * step with the project. Started once, by the main window.
 */
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { watch } from 'vue'
import { useJsonHandelingStore } from '~/stores/jsonHandeling'
import { useProjectActivityStore } from '~/stores/projectActivity'
import { projectNameFromDbPath } from '~/utils/projects'
import { currentProjectOp, onProjectOp, onProjectPhase } from '~/utils/projectSession'
import { projectWindowTitle } from '~/utils/projectStatus'
import type { SaveProgressEvent } from '~/utils/saveProgress'

/** Title of the main window for the project that is open. */
export function currentWindowTitle(): string {
  const json = useJsonHandelingStore()
  const path = json.currentProjectPath
  return projectWindowTitle(path ? projectNameFromDbPath(path) : null, useProjectActivityStore().unsavedShown)
}

/** Starts listening. Returns the function that stops it again. */
export function startProjectActivity(): () => void {
  const json = useJsonHandelingStore()
  const activity = useProjectActivityStore()
  let stopped = false
  const stops: Array<() => void> = [
    onProjectOp((kind) => activity.opChanged(kind)),
    onProjectPhase((phase) => activity.openProgressed(phase)),
    // `sync`: the save that went through is still the running operation,
    // and whoever asked for it has not been answered yet.
    watch(() => json.savesDone, () => activity.saved(json.lastSaveReport), { flush: 'sync' }),
    // Every project that becomes the open one, the same file read again
    // included.
    watch(() => json._sessionId, (now, before) => activity.projectChanged(now, before), { flush: 'sync' }),
    watch(
      () => [json.dirty, json.autosave && !json.saveConflict && !json.saveError] as const,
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
    activity.saveProgressed(event?.payload, json.currentProjectPath)
  }).then((unlisten) => {
    if (stopped) unlisten()
    else stops.push(unlisten)
  }).catch(() => {})

  return () => {
    stopped = true
    for (const stop of stops.splice(0)) stop()
  }
}
