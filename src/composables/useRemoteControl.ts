/**
 * The desktop window's side of remote control: the Companion HTTP API and the
 * web UI on the local network.
 *
 * Both servers live in the backend and know nothing about the board. This
 * window carries out what they are asked to do, and tells the Companion API
 * which sounds there are and which of them play.
 */
import { watch } from 'vue'
import { useAppSettingsStore } from '~/stores/appSettings'
import { useProjectStore } from '~/stores/project'
import { requestPlay, requestStop, requestStopAll } from '~/utils/boardCommands'
import { remoteBoard, remotePublishState } from '~/utils/remote'
import type { Listen } from '~/utils/tauriEvents'
import type { Teardown } from '~/utils/teardown'
import { startWebuiHost } from '~/utils/webuiHost'

/** Changes to the board within this time go out to Companion as one update. */
const PUBLISH_DELAY_MS = 150

/** Payload of the backend's `remote_command` event (Rust `RemoteCommand`). */
interface RemoteCommand {
  action?: string
  id?: unknown
}

/** Call during setup; `start` then brings up the servers that are switched on. */
export function useRemoteControl() {
  const projectStore = useProjectStore()
  const appSettings = useAppSettingsStore()

  function onCommand(command: RemoteCommand | null | undefined): void {
    const id = typeof command?.id === 'string' ? command.id : ''
    if (command?.action === 'trigger') {
      requestPlay(id)
    } else if (command?.action === 'stop') {
      // Stop without an id means all of them.
      if (id) requestStop(id)
      else requestStopAll()
    }
  }

  let publishTimer: ReturnType<typeof setTimeout> | null = null
  function schedulePublish(): void {
    if (publishTimer) clearTimeout(publishTimer)
    publishTimer = setTimeout(() => {
      publishTimer = null
      if (!appSettings.remoteEnabled) return
      remotePublishState(remoteBoard(projectStore.configFile)).catch(() => {})
    }, PUBLISH_DELAY_MS)
  }

  /**
   * Starts the servers the user has switched on and keeps them supplied.
   * A server that cannot start (port taken) leaves its reason in the settings
   * store and does not hold up the rest.
   */
  async function start(teardown: Teardown, listen: Listen): Promise<void> {
    listen<RemoteCommand>('remote_command', (e) => onCommand(e?.payload))
    teardown.add(() => {
      if (publishTimer) clearTimeout(publishTimer)
      publishTimer = null
    })

    if (appSettings.remoteEnabled) {
      try { await appSettings.applyRemote() } catch { /* remoteError set in store */ }
      schedulePublish()
    }
    // Deep only while the remote is on: off, the getter yields a constant and
    // nothing is traversed when a sound starts or stops.
    teardown.add(watch(
      () => {
        if (!appSettings.remoteEnabled) return null
        const config = projectStore.configFile
        return [config?.files, config?.tabList, config?.separators]
      },
      () => { schedulePublish() },
      { deep: true },
    ))
    teardown.add(watch(
      () => appSettings.remoteEnabled,
      (on) => { if (on) schedulePublish() },
    ))

    teardown.add(startWebuiHost())
    if (appSettings.webuiEnabled) {
      try { await appSettings.applyWebui() } catch { /* webuiError set in store */ }
    }
  }

  return { start }
}
