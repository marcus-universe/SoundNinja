import { extractProjectMedia, type ProjectConfig, type SoundFile } from '~/utils/db'
import { dirOf, pathInCopy, resolveMovedPaths } from '~/utils/pathPortability'

/**
 * Sounds whose absolute path does not exist here (project moved, other
 * computer, other OS) are looked up relative to the project file. So are the
 * sounds of a copied project folder, whose old paths still exist.
 * Returns stored path → path found.
 */
export async function locateMovedSounds(board: ProjectConfig, projectPath: string): Promise<Map<string, string>> {
  const files = board.files
  if (!files.length) return new Map()
  const { invoke } = await import('@tauri-apps/api/core')
  const exists = (paths: string[]) => invoke<boolean[]>('paths_exist_abs', { paths })
  const dir = dirOf(projectPath)
  const own = files.map((f) => pathInCopy(f.path, f.relPath, dir))
  // One question for both: is the stored path there, and the one in the copy?
  const flags = await exists([...files.map((f) => f.path), ...own.map((p, i) => p ?? files[i]!.path)])
  const copied = new Map<string, string>()
  const missing: SoundFile[] = []
  const present: string[] = []
  files.forEach((f, i) => {
    const mine = own[i]
    if (mine && flags[files.length + i]) copied.set(f.path, mine)
    else if (flags[i]) present.push(f.path)
    else missing.push(f)
  })
  if (!missing.length) return copied
  const found = await resolveMovedPaths(
    missing.map((f) => ({ path: f.path, relPath: f.relPath })),
    dir,
    [...present, ...copied.values()],
    exists,
  )
  return new Map([...copied, ...found])
}

/**
 * Unpack audio stored in the project for sounds still missing on disk.
 * `located` lists sound ids that were found elsewhere and need no copy.
 * Returns stored path → unpacked path.
 */
export async function unpackEmbeddedSounds(
  board: ProjectConfig,
  projectPath: string,
  projectId: string,
  located: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  const extracted = await extractProjectMedia(projectPath, projectId || 'project', located)
  if (!extracted.length) return map
  const skip = new Set(located)
  const byId = new Map(extracted.map((e) => [e.soundId, e.path]))
  const taken = new Set(board.files.map((f) => f.path))
  for (const f of board.files) {
    const to = f.id && !skip.has(f.id) ? byId.get(f.id) : undefined
    if (!to || to === f.path || taken.has(to)) continue
    taken.add(to)
    map.set(f.path, to)
  }
  return map
}
