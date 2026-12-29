/**
 * The sub-tabs of the settings tabs. A tab without an entry here has none.
 *
 * Sub-tab ids are unique across all tabs, so that `openSettingsTab` can be
 * given either a tab or a sub-tab (`openSettingsTab('soundHotkeys')` opens
 * the controls tab on its sound hotkeys).
 */
export interface SettingsSubtab {
  id: string
  /** Locale key of the label. */
  label: string
  /** Not in the phone UI, where the settings it holds do not exist. */
  desktopOnly?: boolean
}

export const SETTINGS_SUBTABS: Readonly<Record<string, readonly SettingsSubtab[]>> = {
  general: [
    { id: 'general', label: 'settings.tabs.general' },
    { id: 'saving', label: 'settings.general.saving', desktopOnly: true },
    { id: 'integrations', label: 'settings.general.integrations', desktopOnly: true },
  ],
  appearance: [
    { id: 'theme', label: 'settings.appearance.theme' },
    { id: 'window', label: 'settings.appearance.window' },
    { id: 'buttons', label: 'settings.appearance.buttons' },
    { id: 'player', label: 'settings.appearance.player' },
    { id: 'interface', label: 'settings.appearance.interface' },
  ],
  controls: [
    { id: 'behavior', label: 'settings.controls.behavior' },
    { id: 'hotkeys', label: 'settings.hotkeys.actions' },
    { id: 'soundHotkeys', label: 'settings.hotkeys.triggers' },
    { id: 'midi', label: 'settings.midi.title', desktopOnly: true },
  ],
  performance: [
    { id: 'cache', label: 'settings.performance.cache' },
    { id: 'stems', label: 'settings.performance.stems', desktopOnly: true },
    { id: 'speech', label: 'settings.performance.speech', desktopOnly: true },
  ],
}

/** The sub-tabs of `tab` there are in this window (desktop or phone UI). */
export function subtabsOf(tab: string, remote: boolean): SettingsSubtab[] {
  return (SETTINGS_SUBTABS[tab] ?? []).filter((s) => !(remote && s.desktopOnly))
}

/** The tab a sub-tab belongs to, or undefined for an unknown id. */
export function tabOfSubtab(id: string): string | undefined {
  for (const [tab, subs] of Object.entries(SETTINGS_SUBTABS)) {
    if (subs.some((s) => s.id === id)) return tab
  }
  return undefined
}
