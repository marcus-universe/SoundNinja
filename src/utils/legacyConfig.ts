/**
 * The `config.json` of versions before projects existed.
 *
 * Those versions kept one board in the app's data folder. On the first start
 * after the upgrade it is brought over into a project file once; this module
 * only turns the old shape into today's.
 */
import { defaultSettings, type ProjectConfig } from '~/utils/db'

/** What an old `config.json` may hold. Nothing in it can be relied on. */
export interface LegacyConfig {
  settings?: Record<string, unknown>
  tabList?: unknown[]
  files?: unknown[]
  separators?: unknown[]
  tags?: unknown[]
}

/**
 * The board of an old `config.json` as a project.
 *
 * Two things changed shape since: tabs were plain names and are objects now,
 * and the one hue slider gave way to themes. A config from the hue days gets
 * the default theme; the hue itself has no counterpart. Sounds, separators
 * and tags are taken as they are; the import repairs what they lack
 * (`sanitizeConfig`, sound ids).
 */
export function legacyToProjectConfig(old: LegacyConfig): ProjectConfig {
  const settings: Record<string, unknown> = { ...(old.settings ?? {}) }
  if (typeof settings.hue === 'number' && !settings.theme) {
    settings.theme = 'soundninja'
    delete settings.hue
  }
  const tabList = Array.isArray(old.tabList)
    ? old.tabList.map((tab) => (typeof tab === 'string' ? { name: tab } : tab))
    : []
  return {
    settings: { ...defaultSettings(), ...settings },
    tabList,
    files: old.files ?? [],
    separators: old.separators ?? [],
    tags: old.tags ?? [],
  } as ProjectConfig
}
