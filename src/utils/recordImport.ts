/**
 * Where recordings go on the board: what the main window tells the Record
 * Editor about the project, what the editor sends back, and the choice of tab
 * and group in between.
 */
import { newSeparatorId, type GroupTarget } from '~/utils/boardLayout'

/** A tab of the board with its groups, in board order. */
export interface BoardTab {
  name: string
  groups: { id: string; name: string }[]
}

/** Payload of `record_context`, sent when the editor asks and when it gets the focus. */
export interface RecordContext {
  currentTab: string
  /** `All` first. */
  tabs: BoardTab[]
  /** The project keeps its sounds in its own folder and copies them there itself. */
  ownsSounds: boolean
}

/** Payload of `record_import`: clips the editor wrote to disk. */
export interface RecordImport {
  clips: { path: string; name: string }[]
  tab: string
  group: GroupTarget
  groupName?: string
}

/** Payload of `record_imported`, the answer to it. */
export interface RecordImported {
  count: number
  error?: string
}

/** Values of the two lists that stand for something else than a tab or a group. */
export const NEW = '\u0000new'
export const NO_GROUP = '\u0000none'

/** What is chosen in the two lists, with the names typed for new ones. */
export interface ImportChoice {
  tab: string
  newTab: string
  group: string
  newGroup: string
}

/** Names a tab cannot have: nothing, and the one of the built-in tab. */
export function tabNameTaken(name: string): boolean {
  const typed = name.trim().toLowerCase()
  return !typed || typed === 'all'
}

/** The tab the choice means. A new one that is already there is the one that is there. */
export function chosenTab(choice: ImportChoice, tabs: BoardTab[]): string {
  if (choice.tab !== NEW) return choice.tab
  const typed = choice.newTab.trim()
  return tabs.find((tab) => tab.name.toLowerCase() === typed.toLowerCase())?.name ?? typed
}

/** Groups to choose from: the ones of the chosen tab, none for a new one. */
export function groupsToChoose(choice: ImportChoice, tabs: BoardTab[]): BoardTab['groups'] {
  return tabs.find((tab) => tab.name === chosenTab(choice, tabs))?.groups ?? []
}

/**
 * The choice after the board changed: a tab or group that is gone is not
 * chosen any longer.
 */
export function settleChoice(choice: ImportChoice, context: RecordContext): ImportChoice {
  const next = { ...choice }
  if (next.tab !== NEW && !context.tabs.some((tab) => tab.name === next.tab)) next.tab = context.currentTab
  const special = next.group === NEW || next.group === NO_GROUP
  if (!special && !groupsToChoose(next, context.tabs).some((group) => group.id === next.group)) next.group = NO_GROUP
  return next
}

/** What goes to the main window. */
export function importOrder(clips: RecordImport['clips'], choice: ImportChoice, tabs: BoardTab[]): RecordImport {
  const order = { clips, tab: chosenTab(choice, tabs) }
  if (choice.group === NO_GROUP) return { ...order, group: null }
  if (choice.group === NEW) {
    return { ...order, group: { id: newSeparatorId(), create: true }, groupName: choice.newGroup.trim() }
  }
  return { ...order, group: { id: choice.group } }
}
