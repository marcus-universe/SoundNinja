import { invoke } from '@tauri-apps/api/core'

/**
 * State of the web UI server, which shows the board in browsers on the local
 * network. Mirrors the Rust `WebuiStatus`. `clients` counts connected
 * browsers. `token` is the access code in force; it is empty until the first
 * start.
 */
export interface WebuiStatus {
  running: boolean
  port: number
  clients: number
  token: string
}

/**
 * Starts the web UI server on `port` (Tauri command `webui_start`). A server
 * already running is stopped first and its browsers are disconnected.
 *
 * With an empty `token` the backend makes one up; it is in the status that
 * comes back. Rejects when the port cannot be bound.
 */
export async function webuiStart(port: number, token: string): Promise<WebuiStatus> {
  return invoke<WebuiStatus>('webui_start', {
    port,
    token: token.trim() || null,
  })
}

/** Stops the web UI server and disconnects every browser (`webui_stop`). Fine to call when none is running. */
export async function webuiStop(): Promise<WebuiStatus> {
  return invoke<WebuiStatus>('webui_stop')
}

/** Asks the backend whether the web UI server runs, on which port, with which access code and how many browsers (`webui_status`). */
export async function webuiStatus(): Promise<WebuiStatus> {
  return invoke<WebuiStatus>('webui_status')
}

/**
 * A QR code for `url` as SVG markup, made by the backend (`webui_qr_svg`).
 * Rejects for an empty URL and for one longer than 2048 bytes.
 */
export async function webuiQrSvg(url: string): Promise<string> {
  return invoke<string>('webui_qr_svg', { url })
}

const TOKEN_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

/**
 * A new access code for the web UI: 8 random characters, lowercase letters
 * and digits without `i`, `l`, `o`, `0` and `1`, which are easy to misread.
 */
export function makeWebToken(): string {
  const buf = new Uint8Array(8)
  crypto.getRandomValues(buf)
  return Array.from(buf, (b) => TOKEN_ALPHABET[b % TOKEN_ALPHABET.length]).join('')
}
