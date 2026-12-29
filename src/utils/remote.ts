import { invoke } from '@tauri-apps/api/core'
import { captureBoardLayout } from '~/utils/boardLayout'
import { parseOverride } from '~/utils/colorOverride'
import type { ProjectConfig } from '~/utils/db'

/**
 * One IPv4 address of this machine that other devices on the network can
 * reach. Mirrors the Rust `LocalIpInfo`. `primary` marks the one to suggest
 * first.
 */
export interface LocalIp {
  name: string
  ip: string
  primary: boolean
}

/**
 * State of the remote-control server, the HTTP and WebSocket API that
 * Companion and other clients use. Mirrors the Rust `RemoteStatus`. `clients`
 * counts open WebSocket connections only.
 */
export interface RemoteStatus {
  running: boolean
  port: number
  clients: number
}

/**
 * One sound as clients of the remote-control API see it: the id they trigger
 * it by, its name, its tabs and whether it is playing. `color` is there only
 * when the user gave the button colors of its own. Mirrors the Rust
 * `RemoteSound`. The file path is not part of it.
 */
export interface RemoteSound {
  id: string
  name: string
  tabs: string[]
  active: boolean
  color?: RemoteColor
}

/** Colors the user set, as `#rrggbb`. What is not set is left out. Mirrors the Rust `RemoteColor`. */
export interface RemoteColor {
  bg?: string
  text?: string
  border?: string
}

/** One group of a tab with the ids of its sounds, in board order. `name` is empty for a group without one. */
export interface RemoteGroup {
  name: string
  color?: RemoteColor
  sounds: string[]
}

/**
 * One tab in the order of the tab bar, "All" first. `sounds` are the ids of the sounds
 * outside of any group, which the board shows before the groups.
 */
export interface RemoteTab {
  name: string
  color?: RemoteColor
  sounds: string[]
  groups: RemoteGroup[]
}

/** Everything the remote-control API knows about the board. `playing` holds sound ids. */
export interface RemoteBoard {
  sounds: RemoteSound[]
  playing: string[]
  tabs: RemoteTab[]
}

/**
 * Starts the remote-control server on `port` (Tauri command `remote_start`).
 * A server already running is stopped first and its clients are
 * disconnected, so this is also how a new port or token takes effect.
 *
 * An empty `token` means none: whoever can reach the port may read the board
 * and trigger sounds. Rejects when the port cannot be bound; the server is
 * then not running.
 */
export async function remoteStart(port: number, token: string): Promise<RemoteStatus> {
  return invoke<RemoteStatus>('remote_start', {
    port,
    token: token.trim() || null,
  })
}

/** Stops the remote-control server and disconnects its clients (`remote_stop`). Fine to call when none is running. */
export async function remoteStop(): Promise<RemoteStatus> {
  return invoke<RemoteStatus>('remote_stop')
}

/** Asks the backend whether the remote-control server runs, on which port and with how many WebSocket clients (`remote_status`). */
export async function remoteStatus(): Promise<RemoteStatus> {
  return invoke<RemoteStatus>('remote_status')
}

/**
 * Replaces the board the remote-control API hands out and pushes it to every
 * WebSocket client (`remote_publish_state`). The server knows the board only
 * from these calls. `remoteBoard` builds it from the project.
 */
export async function remotePublishState(board: RemoteBoard): Promise<void> {
  await invoke('remote_publish_state', { ...board })
}

/**
 * The addresses under which other devices can reach this machine
 * (`get_local_ips`), the primary one first. Empty when there is none.
 */
export async function getLocalIps(): Promise<LocalIp[]> {
  return invoke<LocalIp[]>('get_local_ips')
}

/** A stored hex color as `#rrggbb`. Undefined for none, for something else, and for fully transparent. */
function plainHex(raw: string | undefined): string | undefined {
  let hex = /^#([0-9a-f]{3,8})$/i.exec(raw?.trim() ?? '')?.[1]
  if (!hex) return undefined
  if (hex.length <= 4) hex = [...hex].map((c) => c + c).join('')
  if (hex.length !== 6 && hex.length !== 8) return undefined
  if (hex.slice(6) === '00') return undefined
  return `#${hex.slice(0, 6).toLowerCase()}`
}

/** Undefined when no color is set, so that the field is missing in the answer. */
function remoteColor(bg?: string, text?: string, border?: string): RemoteColor | undefined {
  const color: RemoteColor = {}
  const parts = { bg: plainHex(bg), text: plainHex(text), border: plainHex(border) }
  for (const key of ['bg', 'text', 'border'] as const) {
    if (parts[key]) color[key] = parts[key]
  }
  return Object.keys(color).length ? color : undefined
}

function overrideColor(raw: string | undefined): RemoteColor | undefined {
  const o = parseOverride(raw)
  return remoteColor(o.bg, o.text, o.border)
}

/** The board of `config` as the remote-control API hands it out. Empty without a project. */
export function remoteBoard(config: ProjectConfig | null | undefined): RemoteBoard {
  if (!config) return { sounds: [], playing: [], tabs: [] }
  const files = (config.files ?? []).filter((f) => f?.id)
  const sounds = files.map((f): RemoteSound => ({
    id: f.id,
    name: f.name,
    tabs: Array.isArray(f.tabs) ? [...f.tabs] : [],
    active: !!f.active,
    color: overrideColor(f.color),
  }))

  const idByPath = new Map(files.map((f) => [f.path, f.id]))
  const ids = (paths: string[]) => paths.flatMap((path) => idByPath.get(path) ?? [])
  const separators = new Map((config.separators ?? []).map((s) => [s.id, s]))
  const tabs = [{ name: 'All', color: '' }, ...(config.tabList ?? [])].map((tab): RemoteTab => {
    const layout = captureBoardLayout(config, tab.name)
    return {
      name: tab.name,
      color: overrideColor(tab.color),
      sounds: ids(layout.orphans),
      groups: layout.groups.map((group) => {
        const sep = separators.get(group.id)
        return {
          name: sep?.name ?? '',
          color: remoteColor(sep?.bgColor, sep?.nameColor, sep?.borderColor),
          sounds: ids(group.paths),
        }
      }),
    }
  })
  return { sounds, playing: sounds.filter((s) => s.active).map((s) => s.id), tabs }
}
