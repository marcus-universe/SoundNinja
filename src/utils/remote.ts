import { invoke } from '@tauri-apps/api/core'
import type { SoundFile } from '~/utils/db'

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
 * it by, its name, its tabs and whether it is playing. Mirrors the Rust
 * `RemoteSound`. The file path is not part of it.
 */
export interface RemoteSound {
  id: string
  name: string
  tabs: string[]
  active: boolean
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
 * WebSocket client (`remote_publish_state`). `playing` holds sound ids. The
 * server knows the board only from these calls. `publishRemoteState` builds
 * both arguments from the project's sounds.
 */
export async function remotePublishState(sounds: RemoteSound[], playing: string[]): Promise<void> {
  await invoke('remote_publish_state', { sounds, playing })
}

/**
 * The addresses under which other devices can reach this machine
 * (`get_local_ips`), the primary one first. Empty when there is none.
 */
export async function getLocalIps(): Promise<LocalIp[]> {
  return invoke<LocalIp[]>('get_local_ips')
}

/** Push current board snapshot to the remote server / WS clients. */
export async function publishRemoteState(files: SoundFile[] | undefined | null): Promise<void> {
  const list = files || []
  const sounds: RemoteSound[] = list
    .filter((f) => f && f.id)
    .map((f) => ({
      id: f.id,
      name: f.name,
      tabs: Array.isArray(f.tabs) ? f.tabs : [],
      active: !!f.active,
    }))
  const playing = sounds.filter((s) => s.active).map((s) => s.id)
  await remotePublishState(sounds, playing)
}
