import { ref } from 'vue'
import { osName } from '~/utils/osName'

/** The audio files the soundboard takes in. */
export const AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg'] as const

// A sound's name is shown without its extension. This list is wider than
// what can be imported: a project may still point at an older FLAC file.
const NAMED_WITHOUT = /\.(wav|mp3|ogg|flac)$/i

/** The file's name without folder and audio extension: `C:\\a\\Air_Horn.mp3` gives `Air_Horn`. */
export function audioFileStem(path: string): string {
  return String(path || '').replace(/^.*[\\/]/, '').replace(NAMED_WITHOUT, '')
}

/**
 * Folder project: whether an import is copied into the project folder or
 * linked there. The import review asks every time; this is the last answer
 * given in this window, which the next review starts with.
 */
export const importPlace = ref<'copy' | 'link'>('copy')

/** Folder-row dest: create a tab named after the folder. */
export const NEW_TAB_DEST = '__new__'

/**
 * One audio file found by the import scan. Mirrors the Rust `ImportAudioFile`:
 * `fileName` is the name with its extension, without the folder.
 */
export type ScannedAudioFile = {
  path: string
  fileName: string
}

/**
 * One immediate subfolder of a scanned folder, with the audio found below it
 * at any depth. Mirrors the Rust `ImportFolderGroup`. The import makes a
 * group named after it.
 */
export type ScannedFolderGroup = {
  name: string
  path: string
  audio: ScannedAudioFile[]
}

/**
 * A dropped or picked folder that holds audio: the files directly in it
 * (`rootAudio`) and one group per subfolder. Mirrors the Rust `ImportFolder`.
 */
export type ScannedFolder = {
  path: string
  name: string
  rootAudio: ScannedAudioFile[]
  groups: ScannedFolderGroup[]
  /** IPC may send snake_case if camelCase rename is skipped. */
  root_audio?: ScannedAudioFile[]
}

/**
 * Answer of the Tauri command `inspect_import_drop`. `skipped` counts the
 * given paths that yielded nothing: not there, not an audio file, or a
 * folder without audio.
 */
export type ImportDropScan = {
  files: ScannedAudioFile[]
  folders: ScannedFolder[]
  skipped: number
}

/**
 * A loose file in the import review. `destTab` names the tab it goes to. A
 * tab that does not exist when the import is applied counts as `All`.
 */
export type ReviewFileRow = ScannedAudioFile & {
  destTab: string
}

/**
 * A folder in the import review. `destTab` is a tab name, `All`, or
 * `NEW_TAB_DEST` for a new tab named after the folder.
 */
export type ReviewFolderRow = ScannedFolder & {
  destTab: string
}

/**
 * What the import review dialog shows and lets the user change. Kept in the
 * app store as `importReview`; null there means no review is open.
 */
export type ImportReviewState = {
  files: ReviewFileRow[]
  folders: ReviewFolderRow[]
  skipped: number
}

type AudioLike = ScannedAudioFile & { file_name?: string }

function normalizeAudio(file: AudioLike): ScannedAudioFile {
  return {
    path: file.path,
    fileName: file.fileName || file.file_name || '',
  }
}

/**
 * The files directly in a scanned folder, with camelCase keys. Falls back to
 * `root_audio` and `file_name`, because the IPC answer may come in snake_case.
 */
export function folderRootAudio(folder: {
  rootAudio?: ScannedAudioFile[]
  root_audio?: ScannedAudioFile[]
}): ScannedAudioFile[] {
  return (folder.rootAudio ?? folder.root_audio ?? []).map(normalizeAudio)
}

/** The subfolder groups of a scanned folder, their files normalised like in `folderRootAudio`. A missing list gives `[]`. */
export function folderGroups(folder: { groups?: ScannedFolderGroup[] }): ScannedFolderGroup[] {
  return (folder.groups ?? []).map((g) => ({
    ...g,
    audio: (g.audio ?? []).map(normalizeAudio),
  }))
}

/** Canonical camelCase arrays after inspect_import_drop IPC. */
export function normalizeImportScan(scan: ImportDropScan | null | undefined): ImportDropScan {
  const files = (scan?.files ?? []).map(normalizeAudio)
  const folders = (scan?.folders ?? []).map((folder) => ({
    ...folder,
    rootAudio: folderRootAudio(folder),
    groups: folderGroups(folder),
  }))
  return {
    files,
    folders,
    skipped: scan?.skipped ?? 0,
  }
}

/**
 * The name a sound gets from its file: `Air_HornLoud.mp3` gives `Air Horn Loud`.
 * Words run together are parted where a capital follows a small letter or a
 * digit, so `USB` stays one word.
 */
export function audioDisplayName(fileName: string): string {
  return audioFileStem(fileName)
    .replaceAll('_', ' ')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Key for comparing paths during an import: backslashes become `/` and the
 * path is lowercased, because on Windows and on a Mac as it comes `A.mp3`
 * and `a.mp3` are one file.
 *
 * Where `caseMatters` (the app runs on Linux), a path that starts with a
 * single `/` keeps its case: there those are two files, and both can be
 * imported. A Windows path in a project that came from another machine is
 * lowercased all the same.
 */
export function pathKey(p: string, caseMatters = osName.value === 'linux'): string {
  const path = String(p || '').replace(/\\/g, '/')
  const posix = path.startsWith('/') && !path.startsWith('//')
  return caseMatters && posix ? path : path.toLowerCase()
}

/** Audio files in a scanned folder: those directly in it plus those of all its groups. */
export function folderAudioCount(folder: ScannedFolder): number {
  return folderRootAudio(folder).length
    + folderGroups(folder).reduce((n, g) => n + g.audio.length, 0)
}
