import { listen as tauriListen, type EventCallback, type UnlistenFn } from '@tauri-apps/api/event'
import type { Teardown } from '~/utils/teardown'

/**
 * `listen()` from Tauri whose handle is released with the component at the
 * latest. The handle it resolves to may be called earlier; either way it runs
 * once.
 */
export type Listen = <T = unknown>(event: string, handler: EventCallback<T>) => Promise<UnlistenFn>

/**
 * Tauri hands out an event handle asynchronously, so a component can be gone
 * before its handle arrives. Going through the component's teardown covers
 * both orders.
 */
export function createListen(teardown: Teardown): Listen {
  return (event, handler) => {
    const handle = tauriListen(event, handler).then((unlisten) => teardown.add(unlisten))
    // Outside the desktop window there is no backend to listen to. Callers
    // that need the handle still get the rejection.
    handle.catch(() => {})
    return handle
  }
}
