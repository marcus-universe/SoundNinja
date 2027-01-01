/** Names and places of the sound files the Record Editor writes. */
import { invoke } from '@tauri-apps/api/core'

/** `name` as a WAV file name every system takes. `fallback` stands in when nothing is left of it. */
export function wavFileName(name: string, fallback = 'recording'): string {
  // Control characters are exactly what a file name must not contain.
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim() || fallback
  return /\.wav$/i.test(cleaned) ? cleaned : `${cleaned}.wav`
}

/** Folder and file name of a path of either kind, the separator staying with the folder. */
export function splitPath(path: string): { folder: string; file: string } {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1
  return { folder: path.slice(0, at), file: path.slice(at) }
}

/**
 * A path in `folder` for a file called `fileName` that overwrites neither a
 * file there nor one of `taken`, with a number added when needed. Adds it to
 * `taken`.
 */
export async function freePath(folder: string, fileName: string, taken: Set<string> = new Set()): Promise<string> {
  const separator = folder.includes('\\') && !folder.includes('/') ? '\\' : '/'
  const base = `${folder.replace(/[\\/]+$/, '')}${separator}`
  const dot = fileName.lastIndexOf('.')
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName
  const extension = dot > 0 ? fileName.slice(dot) : ''
  let path = base + fileName
  for (let n = 2; taken.has(path) || await invoke<boolean>('path_exists_abs', { path }); n++) {
    path = `${base}${stem}_${n}${extension}`
  }
  taken.add(path)
  return path
}
