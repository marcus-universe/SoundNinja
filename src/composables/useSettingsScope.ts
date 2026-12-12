/**
 * The pieces the settings are built from talk to each other through
 * provide / inject:
 *
 * - The overlay provides the search query (`provideSettingsSearch`).
 * - A `SettingsSection` is a scope: it shows while one of its rows matches
 *   the query, and counts as a row of the scope around it, so that a tab
 *   with no match disappears from the results as a whole.
 * - A `SettingRow` registers in the nearest scope and hands the ids of its
 *   label and hint to the control inside it (`useSettingRowLabel`), so that
 *   a checkbox or a list in a row is named by the row's text.
 * - The overlay also provides which sub-tab each tab shows
 *   (`provideSettingsSubtabs`). A section that names a sub-tab shows only
 *   on it; while a search runs every section shows, so results come from
 *   all sub-tabs.
 */
import {
  computed,
  inject,
  onBeforeUnmount,
  provide,
  ref,
  shallowReactive,
  type ComputedRef,
  type InjectionKey,
  type Ref,
} from 'vue'
import { queryWords } from '~/utils/settingsSearch'

const QUERY: InjectionKey<Ref<string>> = Symbol('settings-query')
const SCOPE: InjectionKey<Scope> = Symbol('settings-scope')
const ROW: InjectionKey<RowLabel> = Symbol('setting-row')
const SUBTABS: InjectionKey<SubtabState> = Symbol('settings-subtabs')

/** Which sub-tab each tab shows; given by the overlay. */
export interface SubtabState {
  /** The sub-tab `tab` shows now. */
  current(tab: string): string | undefined
  select(tab: string, sub: string): void
  /** True while a search runs: sections ignore their sub-tab then. */
  searching: ComputedRef<boolean>
}

interface Scope {
  add(matches: ComputedRef<boolean>): () => void
}

export interface RowLabel {
  labelId: string
  describedBy: ComputedRef<string | undefined>
}

/** Called by the overlay: the query the rows below match against. */
export function provideSettingsSearch(query: Ref<string>): void {
  provide(QUERY, query)
}

/** The words of the current query; empty when nothing is searched. */
export function useSettingsQuery(): ComputedRef<string[]> {
  const query = inject(QUERY, ref(''))
  return computed(() => queryWords(query.value))
}

/** Puts `matches` into the nearest scope for as long as the component lives. */
export function useSettingsMatch(matches: ComputedRef<boolean>): void {
  const scope = inject(SCOPE, null)
  if (!scope) return
  const remove = scope.add(matches)
  onBeforeUnmount(remove)
}

/**
 * Makes the calling component a scope. `visible` is true while nothing is
 * searched, or while one of the rows inside matches; the scope reports
 * that to the scope around it.
 */
export function useSettingsScope(): { visible: ComputedRef<boolean> } {
  const words = useSettingsQuery()
  const members = shallowReactive(new Set<ComputedRef<boolean>>())
  provide(SCOPE, {
    add(matches) {
      members.add(matches)
      return () => { members.delete(matches) }
    },
  })
  const visible = computed(() => {
    if (!words.value.length) return true
    for (const matches of members) if (matches.value) return true
    return false
  })
  useSettingsMatch(visible)
  return { visible }
}

/** Called by the overlay: which sub-tab of each tab is shown. */
export function provideSettingsSubtabs(state: SubtabState): void {
  provide(SUBTABS, state)
}

/** The sub-tab state, or null outside the overlay (all sections show). */
export function useSettingsSubtabs(): SubtabState | null {
  return inject(SUBTABS, null)
}

/** Called by `SettingRow`: hands its label to the control inside. */
export function provideSettingRowLabel(label: RowLabel): void {
  provide(ROW, label)
}

/**
 * The label of the row a control sits in, or null outside a row. A control
 * with a name of its own (`aria-label`) keeps that.
 */
export function useSettingRowLabel(): RowLabel | null {
  return inject(ROW, null)
}
