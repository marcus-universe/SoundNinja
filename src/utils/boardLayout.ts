import type { ProjectConfig, SoundFile } from '~/utils/db'
import { normalizeSpot, type Spot } from '~/utils/freePlacement'

/**
 * Board layout of one tab: loose sounds first, then each group with its
 * members. Sounds are referenced by path, groups by separator id.
 *
 * In memory a tab keeps one shared number line: `sound.index` /
 * `sound.tabIndexes[tab]` and `separator.position`. A sound belongs to the
 * group whose marker precedes it. That is compact but fragile — two entries
 * with the same number are enough to move a sound into another group. So the
 * project file stores membership explicitly (see `sound_tabs.group_id`) and
 * the number line is rebuilt from it on load.
 */
export interface BoardLayout {
  orphans: string[]
  groups: { id: string; paths: string[] }[]
}

function finite(n: unknown): number {
  const v = Number(n)
  return Number.isFinite(v) ? v : Number.MAX_SAFE_INTEGER
}

/** Tab order key for a sound (global index on "All"). */
export function soundOrderOnTab(sound: SoundFile, tab: string): number {
  if (tab === 'All') return sound.index ?? 0
  return sound.tabIndexes?.[tab] ?? 0
}

/**
 * Writes what `soundOrderOnTab` reads: `sound.index` on "All",
 * `sound.tabIndexes[tab]` on any other tab. Does not check that the sound is
 * on the tab or that the number is still free there.
 */
export function setSoundOrderOnTab(sound: SoundFile, tab: string, order: number): void {
  if (tab === 'All') {
    sound.index = order
    return
  }
  if (!sound.tabIndexes) sound.tabIndexes = {}
  sound.tabIndexes[tab] = order
}

/** Puts the button of a sound at a spot on a tab; undefined gives it back to the layout. */
export function setSoundSpotOnTab(sound: SoundFile, tab: string, spot: Spot | undefined): void {
  const valid = normalizeSpot(spot)
  if (valid) {
    sound.tabSpots = { ...sound.tabSpots, [tab]: valid }
  } else if (sound.tabSpots && tab in sound.tabSpots) {
    const { [tab]: _gone, ...rest } = sound.tabSpots
    if (Object.keys(rest).length) sound.tabSpots = rest
    else delete sound.tabSpots
  }
}

/** `All` plus every tab the project lists. */
export function boardTabNames(config: ProjectConfig): string[] {
  const out = ['All']
  for (const t of config.tabList ?? []) {
    if (t?.name && !out.includes(t.name)) out.push(t.name)
  }
  return out
}

function soundsOnTab(config: ProjectConfig, tab: string): SoundFile[] {
  // Array.prototype.sort is stable: equal keys keep file order.
  return (config.files ?? [])
    .filter((f) => f.tabs?.includes(tab))
    .sort((a, b) => finite(soundOrderOnTab(a, tab)) - finite(soundOrderOnTab(b, tab)))
}

function separatorsOnTab(config: ProjectConfig, tab: string) {
  return (config.separators ?? [])
    .filter((s) => s.tab === tab)
    .slice()
    .sort((a, b) => finite(a.position) - finite(b.position))
}

/** Snapshot orphans + groups with member paths from current positions. */
export function captureBoardLayout(config: ProjectConfig, tab: string): BoardLayout {
  const sounds = soundsOnTab(config, tab)
  const seps = separatorsOnTab(config, tab)
  if (seps.length === 0) {
    return { orphans: sounds.map((s) => s.path), groups: [] }
  }

  const orphans: string[] = []
  const groups = seps.map((s) => ({ id: s.id, paths: [] as string[] }))
  for (const sound of sounds) {
    const order = finite(soundOrderOnTab(sound, tab))
    let owner = -1
    for (let i = 0; i < seps.length; i++) {
      if (order >= finite(seps[i]!.position)) owner = i
      else break
    }
    if (owner < 0) orphans.push(sound.path)
    else groups[owner]!.paths.push(sound.path)
  }
  return { orphans, groups }
}

/**
 * Build a layout from explicit membership (`groupOf(path)` → separator id).
 * A sound naming a group that no longer exists on this tab becomes an orphan.
 */
export function layoutFromMembership(
  config: ProjectConfig,
  tab: string,
  groupOf: (path: string) => string | null | undefined,
): BoardLayout {
  const seps = separatorsOnTab(config, tab)
  const groups = seps.map((s) => ({ id: s.id, paths: [] as string[] }))
  const byId = new Map(groups.map((g) => [g.id, g]))
  const orphans: string[] = []
  for (const sound of soundsOnTab(config, tab)) {
    const group = byId.get(groupOf(sound.path) ?? '')
    if (group) group.paths.push(sound.path)
    else orphans.push(sound.path)
  }
  return { orphans, groups }
}

/**
 * Keep sounds the incoming layout does not mention.
 *
 * A layout read from the screen only lists the buttons that are visible —
 * with a search or tag filter active that is a subset of the tab. Writing it
 * back as-is left the hidden sounds on their old numbers, which then collided
 * with the new ones and reshuffled groups. Hidden sounds stay in their
 * section, right behind the visible neighbour they followed before.
 */
export function mergeHiddenIntoLayout(current: BoardLayout, incoming: BoardLayout): BoardLayout {
  const listed = new Set<string>([...incoming.orphans, ...incoming.groups.flatMap((g) => g.paths)])
  const seen = new Set<string>()
  const unique = (paths: string[]) => paths.filter((p) => {
    if (!p || seen.has(p)) return false
    seen.add(p)
    return true
  })

  const merge = (before: string[], next: string[]): string[] => {
    const out = unique(next)
    let anchor = -1
    for (const path of before) {
      if (listed.has(path)) {
        const at = out.indexOf(path)
        if (at >= 0) anchor = at
        continue
      }
      if (seen.has(path)) continue
      seen.add(path)
      out.splice(anchor + 1, 0, path)
      anchor += 1
    }
    return out
  }

  const currentById = new Map(current.groups.map((g) => [g.id, g.paths]))
  const orphans = merge(current.orphans, incoming.orphans)
  const groups = incoming.groups.map((g) => ({
    id: g.id,
    paths: merge(currentById.get(g.id) ?? [], g.paths),
  }))
  // Members of a group the incoming layout dropped fall back to the orphans.
  const incomingIds = new Set(incoming.groups.map((g) => g.id))
  for (const g of current.groups) {
    if (incomingIds.has(g.id)) continue
    for (const path of g.paths) {
      if (listed.has(path) || seen.has(path)) continue
      seen.add(path)
      orphans.push(path)
    }
  }
  return { orphans, groups }
}

/**
 * Rewrite dense interleaved order for a tab: orphan sounds, then each group
 * marker + its members. Sounds of the tab that `layout` does not list are
 * appended to the orphans / kept via `mergeHiddenIntoLayout` by the caller;
 * anything still unlisted lands after the last entry so numbers never collide.
 */
export function applyBoardLayout(config: ProjectConfig, tab: string, layout: BoardLayout): void {
  changingGroups(config, tab, () => orderByLayout(config, tab, layout))
}

/**
 * Makes a change to the groups of a tab. A spot is a place in one group: a
 * sound that is in another one afterwards loses it.
 */
export function changingGroups(config: ProjectConfig, tab: string, change: () => void): void {
  const placedByHand = (config.files ?? []).filter((f) => f.tabSpots?.[tab])
  const before = placedByHand.length ? groupMembership(config, tab) : null
  change()
  if (!before) return
  const now = groupMembership(config, tab)
  for (const f of placedByHand) {
    if (before.get(f.path) !== now.get(f.path)) setSoundSpotOnTab(f, tab, undefined)
  }
}

function orderByLayout(config: ProjectConfig, tab: string, layout: BoardLayout): void {
  const byPath = new Map((config.files ?? []).map((f) => [f.path, f]))
  const sepById = new Map((config.separators ?? []).map((s) => [s.id, s]))
  const placed = new Set<string>()
  let seq = 0
  const place = (path: string) => {
    const f = byPath.get(path)
    if (!f || placed.has(path) || !f.tabs?.includes(tab)) return
    placed.add(path)
    setSoundOrderOnTab(f, tab, seq++)
  }
  for (const path of layout.orphans) place(path)
  for (const g of layout.groups) {
    const sep = sepById.get(g.id)
    if (sep && sep.tab === tab) sep.position = seq++
    for (const path of g.paths) place(path)
  }
  for (const f of config.files ?? []) {
    if (f.tabs?.includes(tab) && !placed.has(f.path)) setSoundOrderOnTab(f, tab, seq++)
  }
  // Group markers of this tab the layout skipped still need a unique slot.
  const listedSeps = new Set(layout.groups.map((g) => g.id))
  for (const s of config.separators ?? []) {
    if (s.tab === tab && !listedSeps.has(s.id)) s.position = seq++
  }
}

/** Path → separator id for every grouped sound of a tab. */
export function groupMembership(config: ProjectConfig, tab: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const g of captureBoardLayout(config, tab).groups) {
    for (const path of g.paths) out.set(path, g.id)
  }
  return out
}

/**
 * The layout with the sound at `path` moved next to the one at `target`:
 * after it when `after`, otherwise before it, in whatever section `target`
 * is in (the strip above the groups, or a group). Null when either sound is
 * not in the layout or they are the same. The layout given is not changed.
 *
 * This is how a sound is moved with the keyboard or a controller, one
 * neighbour at a time.
 */
export function moveInLayout(layout: BoardLayout, path: string, target: string, after: boolean): BoardLayout | null {
  if (path === target) return null
  const next: BoardLayout = {
    orphans: [...layout.orphans],
    groups: layout.groups.map((g) => ({ id: g.id, paths: [...g.paths] })),
  }
  const sections = [next.orphans, ...next.groups.map((g) => g.paths)]
  const from = sections.find((s) => s.includes(path))
  const to = sections.find((s) => s.includes(target))
  if (!from || !to) return null
  from.splice(from.indexOf(path), 1)
  to.splice(to.indexOf(target) + (after ? 1 : 0), 0, path)
  return next
}

/** A fresh id for a group marker (separator). */
export function newSeparatorId(): string {
  return `sep_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Where `moveToGroup` puts the sounds: into an existing group, into a new
 * group made for them (`create`), or out of every group (`null`).
 */
export type GroupTarget = { id: string; create?: boolean } | null

/**
 * The layout with the sounds at `paths` taken out of their sections and put
 * together, in board order, at the end of the target. A new group is placed
 * right after the group the first of them was in, or first of all groups
 * when it was in none, so it appears where the sounds were. Null when none
 * of the paths is in the layout or the target group does not exist. The
 * layout given is not changed.
 */
export function moveToGroup(layout: BoardLayout, paths: string[], target: GroupTarget): BoardLayout | null {
  const wanted = new Set(paths)
  const inOrder = [...layout.orphans, ...layout.groups.flatMap((g) => g.paths)].filter((p) => wanted.has(p))
  const moving = [...new Set(inOrder)]
  if (!moving.length) return null
  if (target && !target.create && !layout.groups.some((g) => g.id === target.id)) return null
  if (target?.create && layout.groups.some((g) => g.id === target.id)) return null

  const firstGroup = layout.groups.findIndex((g) => g.paths.includes(moving[0]!))
  const keep = (list: string[]) => list.filter((p) => !wanted.has(p))
  const next: BoardLayout = {
    orphans: keep(layout.orphans),
    groups: layout.groups.map((g) => ({ id: g.id, paths: keep(g.paths) })),
  }
  if (!target) {
    next.orphans.push(...moving)
  } else if (target.create) {
    next.groups.splice(firstGroup + 1, 0, { id: target.id, paths: moving })
  } else {
    next.groups.find((g) => g.id === target.id)!.paths.push(...moving)
  }
  return next
}

/**
 * Fill missing tab/order keys, then densify each tab so group markers keep
 * slots on the same number line as sounds. Sound-only compacting (0..n)
 * steals those slots and shuffles group membership on load.
 */
export function normalizeBoardIndexes(config: ProjectConfig): void {
  const files = config.files
  if (!files) return

  for (const f of files) {
    if (!Array.isArray(f.tabs)) f.tabs = ['All']
    if (!f.tabs.includes('All')) f.tabs.unshift('All')
    if (!f.tabIndexes) f.tabIndexes = {}
    for (const key of Object.keys(f.tabIndexes)) {
      if (!f.tabs.includes(key)) delete f.tabIndexes[key]
    }
    for (const key of Object.keys(f.tabSpots ?? {})) {
      if (!f.tabs.includes(key)) setSoundSpotOnTab(f, key, undefined)
    }
  }

  for (const tab of boardTabNames(config)) {
    const inTab = files.filter((f) => f.tabs?.includes(tab))
    const seps = (config.separators ?? []).filter((s) => s.tab === tab)
    let max = -1
    const isSet = (v: unknown): v is number =>
      typeof v === 'number' && Number.isFinite(v) && v < Number.MAX_SAFE_INTEGER
    for (const f of inTab) {
      const raw = tab === 'All' ? f.index : f.tabIndexes[tab]
      if (isSet(raw)) max = Math.max(max, raw)
    }
    for (const s of seps) {
      if (isSet(s.position)) max = Math.max(max, s.position)
    }
    // A sound new to this tab has no slot yet: it goes to the end.
    for (const f of inTab) {
      const raw = tab === 'All' ? f.index : f.tabIndexes[tab]
      if (!isSet(raw)) setSoundOrderOnTab(f, tab, ++max)
    }
    applyBoardLayout(config, tab, captureBoardLayout(config, tab))
  }
}

/**
 * Takes a tab off the board: its entry, its groups, and its name on every
 * sound. The sounds stay on `All`. A leftover reference on a sound would make
 * the tab come back on the next open (tabs are rebuilt from what sounds use).
 */
export function removeTabFrom(config: ProjectConfig, name: string): void {
  config.tabList = (config.tabList ?? []).filter((t) => t.name !== name)
  config.separators = (config.separators ?? []).filter((s) => s.tab !== name)
  for (const f of config.files ?? []) {
    if (f.tabs?.includes(name)) f.tabs = f.tabs.filter((t) => t !== name)
    if (f.tabIndexes && name in f.tabIndexes) delete f.tabIndexes[name]
    setSoundSpotOnTab(f, name, undefined)
  }
}

/**
 * Gives a tab another name, on the tab itself, on its sounds and on its
 * groups. False, and nothing changed, when there is no such tab, the name is
 * empty or the same, or another tab has it.
 */
export function renameTabIn(config: ProjectConfig, oldName: string, newName: string): boolean {
  const tab = (config.tabList ?? []).find((t) => t.name === oldName)
  if (!tab) return false
  const trimmed = String(newName ?? '').trim()
  if (!trimmed || trimmed === oldName) return false
  if (config.tabList.some((t) => t.name === trimmed)) return false
  tab.name = trimmed
  for (const f of config.files ?? []) {
    const idx = f.tabs?.indexOf(oldName) ?? -1
    if (idx !== -1) f.tabs[idx] = trimmed
    if (f.tabIndexes && oldName in f.tabIndexes) {
      f.tabIndexes[trimmed] = f.tabIndexes[oldName] ?? 0
      delete f.tabIndexes[oldName]
    }
    const spot = f.tabSpots?.[oldName]
    if (spot) {
      setSoundSpotOnTab(f, oldName, undefined)
      setSoundSpotOnTab(f, trimmed, spot)
    }
  }
  for (const s of config.separators ?? []) {
    if (s.tab === oldName) s.tab = trimmed
  }
  return true
}
