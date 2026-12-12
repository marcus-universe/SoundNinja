/**
 * Settings bound straight to their store: the control reads the store and
 * writes through its setter. There is no copy in the component to keep in
 * step, so a change made elsewhere (another window, the menu, opening a
 * project) shows at once.
 */
import { computed, type WritableComputedRef } from 'vue'
import { useProjectStore } from '~/stores/project'
import type { Settings } from '~/utils/db'

/** A value read with `get` and written with `set`. */
export function bindSetting<T>(get: () => T, set: (value: T) => unknown): WritableComputedRef<T> {
  return computed({
    get,
    set: (value: T) => {
      const done = set(value)
      if (done instanceof Promise) done.catch((e) => console.error('Failed to save a setting', e))
    },
  })
}

/**
 * A setting stored in the project file. `read` turns the stored value
 * (missing in an older project) into the one to show.
 */
export function projectSetting<K extends keyof Settings, T>(
  key: K,
  read: (stored: Settings[K] | undefined) => T,
): WritableComputedRef<T> {
  const projectStore = useProjectStore()
  return bindSetting(
    () => read(projectStore.configFile?.settings?.[key]),
    (value: T) => projectStore.setSetting(key, value),
  )
}

/** Reads a stored flag that is on unless it was switched off. */
export const onUnlessOff = (stored: unknown): boolean => stored !== false
/** Reads a stored flag that is off unless it was switched on. */
export const offUnlessOn = (stored: unknown): boolean => stored === true
