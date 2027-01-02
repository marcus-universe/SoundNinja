import { defineStore } from 'pinia'
import { markRaw, toRaw } from 'vue'
import {
  readProject, commitProject, copyProject, loadProject, isProjectChanged,
  adoptLoadedProject, expectNewProject, forgetProject, projectFileExists, upsertGifBlob,
  withProjectDb, type GifBlobRow,
  saveConfig, saveMeta, saveHistory, saveSnapshot, loadLatestSnapshot,
  emptyConfig, defaultMeta, gcOrphanGifs, sanitizeConfig,
  healFolderTabMembership, mergeTabsFromUsage, mergeSoundInto, dedupeSoundsByPath,
  ensurePerSoundVolume, shouldRestoreClearedBoard, PROJECT_FORMAT_VERSION,
  type ProjectConfig, type ProjectMeta, type SoundFile, type Separator, type Settings,
  type ButtonAlign, type SoundTag, type SortMode, type CommitReport, normalizeSortMode,
} from '~/utils/db'
import { mergeDuplicates, type DuplicateGroup } from '~/utils/duplicates'
import { createSaveGate, reportProjectPhase, runCopy, runProjectOp } from '~/utils/projectSession'
import {
  applyBoardLayout, boardTabNames, captureBoardLayout, changingGroups, groupMembership, mergeHiddenIntoLayout, moveToGroup,
  newSeparatorId, normalizeBoardIndexes, removeTabFrom, renameTabIn, setSoundOrderOnTab, setSoundSpotOnTab,
  soundOrderOnTab,
  type BoardLayout, type GroupTarget,
} from '~/utils/boardLayout'
import { normalizeGroupHeight, type Spot } from '~/utils/freePlacement'
import { normalizeGroupWidth } from '~/utils/groupPacking'
import { dirOf, toRelativePath } from '~/utils/pathPortability'
import { locateMovedSounds, unpackEmbeddedSounds } from '~/utils/soundLocate'
import { resolveImportedPaths } from '~/utils/soundboardZip'
import { checkFilled, claimProjectFolder, fillProblem, fillProjectFolder, releaseProjectFolder } from '~/utils/projectFolder'
import {
  beginFolderSession, endFolderSession, linkOnImport, linkedFolders, syncFolder, type SyncHost,
} from '~/utils/folderSync'
import { filterBoard } from '~/utils/boardFilter'
import { folderName, tabFolders, type FolderOp, type FolderOpResult } from '~/utils/folderLayout'
import { ensureSoundIds, newSoundId } from '~/utils/soundId'
import { isRemote } from '~/utils/runtime'
import { sameFilePath } from '~/utils/osName'
import { revokeAllGifUrls } from '~/utils/gifCache'
import {
  NEW_TAB_DEST,
  audioDisplayName,
  folderGroups,
  folderRootAudio,
  pathKey,
  type ImportReviewState,
} from '~/utils/importReview'

/** Deep clone helper. Config is pure JSON data, so a JSON round-trip both
 *  deep-clones and strips Vue reactive Proxies (which structuredClone rejects). */
function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v))
}

/**
 * A copy of the board that is kept, not shown: undo/redo entries and the
 * state at open or last save. Marked raw so Vue neither wraps nor walks it —
 * the history can hold a hundred full boards, and every deep watcher on the
 * store would otherwise traverse all of them on each change.
 */
function frozenCopy<T extends object>(v: T): T {
  return markRaw(clone(v))
}

/** Cap undo/redo stacks so memory stays bounded for large projects. */
const MAX_HISTORY = 50
/** Color-wheel ticks within this window share one undo snapshot. */
const COLOR_BURST_MS = 400

/** Debounce for "save after every change". */
const AUTOSAVE_DEBOUNCE_MS = 200

/** What happened while a project was opened — shown to the user when notable. */
export interface OpenReport {
  /** The board came from a recovery copy instead of the live tables. */
  recovered: 'snapshot' | 'backup' | null
  /** Sounds found again relative to the project file (moved folder / other OS). */
  relinked: number
  /** Sounds unpacked from audio stored inside the project. */
  extracted: number
  /** File was written by an older format and has been brought up to date. */
  upgraded: boolean
}

function emptyOpenReport(): OpenReport {
  return { recovered: null, relinked: 0, extracted: 0, upgraded: false }
}

/** History entries already in the project file: id → JSON size. */
let storedHistory = new Map<number, number>()

let appVersionCache: string | null = null
async function appVersion(): Promise<string> {
  if (appVersionCache != null) return appVersionCache
  try {
    const { getVersion } = await import('@tauri-apps/api/app')
    appVersionCache = await getVersion()
  } catch {
    appVersionCache = ''
  }
  return appVersionCache
}

function newProjectId(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  }
}

/** What a folder project stores inside its file: no sounds and no images, they are next to it. */
const FOLDER_META = { folderSync: true, embedAudio: false, embedGifs: false, saveOptionsSet: true } as const

/** How a project is opened (see `openProject`). */
export interface OpenOptions {
  create?: boolean
  discardEdits?: boolean
  folder?: boolean
  saveTo?: { target: string; link: boolean }
}

/** How a save was asked for. */
export interface SaveRequest {
  /**
   * The board is written into a file it was not read from or copied into:
   * recovery snapshots found there belong to another board and are removed.
   */
  fresh?: boolean
  /** Have the backend report progress (manual saves show a bar). */
  progress?: boolean
  /** Write even though the file was changed outside the app. */
  force?: boolean
  /** An autosave: skipped when nothing changed since the last save. */
  background?: boolean
}

/**
 * Source of `_sessionId`. A number is never handed out twice, also not after
 * a project switch was taken back: work started for the project that did not
 * come to be must not pass for work of a later one.
 */
let sessionCounter = 0

/**
 * Message of the error `openProject` rejects with when the board of the
 * project still open was changed while the other one was loading. Nothing
 * was replaced then; the caller settles the change (save, ask) and opens
 * again. Test for it with `isEditedDuringOpen`.
 */
export const EDITED_DURING_OPEN = 'EDITED_DURING_OPEN'

/**
 * True for the error of an open that was called off with
 * `EDITED_DURING_OPEN`. `openProjectFlow` then settles the unsaved change
 * and opens again.
 */
export function isEditedDuringOpen(e: unknown): boolean {
  return (e instanceof Error ? e.message : String(e ?? '')).startsWith(EDITED_DURING_OPEN)
}



/** Several requests folded into one save: it must satisfy each of them. */
function mergeSaveRequests(a: SaveRequest, b: SaveRequest): SaveRequest {
  return {
    fresh: !!(a.fresh || b.fresh),
    progress: !!(a.progress || b.progress),
    force: !!(a.force || b.force),
    background: !!(a.background && b.background),
  }
}

type SaveGate = ReturnType<typeof createSaveGate<SaveRequest>>
const saveGates = new WeakMap<object, SaveGate>()

/**
 * The single-flight save of one store instance (see `projectSession`).
 *
 * Keyed by the raw store: `this` in an action can be a different proxy on
 * every call, and a gate per proxy would let saves run side by side.
 */
function saveGateFor(store: { saveNow(opts: SaveRequest): Promise<void> }): SaveGate {
  const key = toRaw(store)
  let gate = saveGates.get(key)
  if (!gate) {
    gate = createSaveGate<SaveRequest>(
      (opts) => runProjectOp('save', () => store.saveNow(opts)),
      mergeSaveRequests,
    )
    saveGates.set(key, gate)
  }
  return gate
}

/**
 * Rewrite sound paths in a board and in history entries. An entry that
 * changed differs from its stored copy, so it is dropped from `stored` and
 * sent again with the next save.
 */
function remapPaths(
  map: Map<string, string>,
  board: ProjectConfig,
  history: ProjectConfig[],
  stored: Map<number, number>,
): void {
  if (!map.size) return
  const apply = (config: ProjectConfig): boolean => {
    let changed = false
    for (const f of config.files ?? []) {
      const to = map.get(f.path)
      if (to) { f.path = to; changed = true }
    }
    return changed
  }
  apply(board)
  for (const snap of history) {
    if (apply(snap) && snap._hid != null) stored.delete(snap._hid)
  }
  dedupeSoundsByPath(board)
}

/**
 * Files a folder project moved since `trackFolderMoves` was last set, old
 * path → new path. Save As uses it to put the board back when the new
 * project could not be written.
 */
let folderMoves: Map<string, string> | null = null

/**
 * Sounds of the open project that exist only as a copy unpacked from the
 * project file (by path). A conversion to a folder project copies these in
 * even when it links the rest: that copy is the only one there is.
 */
let unpackedFiles = new Set<string>()

/**
 * The open project: its board (`configFile`), the path of its file, the
 * undo/redo history, and everything about opening and saving it. Despite the
 * name no JSON file is involved: the project is a SQLite file, read and
 * written through `utils/db`.
 *
 * Changes to sounds, tabs, groups, tags and project settings are made
 * through the actions, which note the change so that it gets saved (see
 * `schedulePersist`). Opening, saving, Save As and discarding are queued
 * through `utils/projectSession` and never overlap.
 *
 * In a browser that shows the web UI the board is a copy of the desktop's:
 * nothing is saved there, and the `remoteMirror` plugin sends the user's
 * actions to the desktop.
 */
export const useProjectStore = defineStore('project', {
  state: () => ({
    currentProjectPath: null as string | null,
    configFile: emptyConfig() as ProjectConfig,
    filteredFiles: [] as SoundFile[],
    /** Snapshot taken when a project is opened — used to Discard changes. */
    openingSnapshot: null as ProjectConfig | null,
    dirty: false,
    saving: false,
    missingPaths: [] as string[],
    _persistTimer: null as ReturnType<typeof setTimeout> | null,
    _searchTerm: '',
    /** Stepwise undo history for soundboard mutations (sounds/tabs/separators). */
    undoStack: [] as ProjectConfig[],
    redoStack: [] as ProjectConfig[],
    /** When true, mutations skip pushBeforeChange (undo/redo restore path). */
    _historySuspended: false,
    /** Last color mutation timestamp for burst-undo coalescing. */
    _colorBurstAt: 0,
    /** Next persist may write zero sounds. Set only by an intentional clear. */
    _allowEmptyPersist: false,
    /** Embed options + stable id of the open project. */
    projectMeta: defaultMeta() as ProjectMeta,
    /** Save automatically after changes (app setting). Off = manual Save only. */
    autosave: true,
    /** 0 = right after every change, otherwise at most every N seconds. */
    autosaveIntervalSec: 0,
    /** Message of the last failed background save. Cleared by the next good one. */
    saveError: null as string | null,
    /** Result of the last save (embedded audio counts, files that were missing). */
    lastSaveReport: null as CommitReport | null,
    /** Counts the saves of this window that went through. */
    savesDone: 0,
    /** What the last `openProject` had to do (recover, relink, unpack). */
    lastOpenReport: emptyOpenReport() as OpenReport,
    /** Undo/redo stacks as of the last save — what Discard goes back to. */
    _savedUndo: [] as ProjectConfig[],
    _savedRedo: [] as ProjectConfig[],
    /** Source of undo/redo entry ids. */
    _hidSeq: 0,
    /**
     * The last save was refused because the project file was changed by
     * something else. Autosave pauses until the user decided what to do.
     */
    saveConflict: false,
    /** Counts refused saves. The app asks what to do every time it moves. */
    conflictCount: 0,
    /** Bumped by every change; tells a finishing save whether it is already stale. */
    _changeSeq: 0,
    /** `_changeSeq` of the last change the user made (housekeeping excluded). */
    _dirtySeq: 0,
    /** `_changeSeq` the file on disk corresponds to. */
    _savedSeq: 0,
    /** Bumped when another project becomes the open one. */
    _sessionId: 0,
    /** First save of a session writes a `.bak` and an in-file snapshot. */
    _sessionSaved: false,
    /**
     * Folder project: what the last sync with the folder could not do, as
     * the backend put it. Null when everything went through.
     */
    folderSyncError: null as string | null,
    /** Folder project: the sounds folder could not be read at the last sync. */
    folderUnreadable: false,
    /** Folder project: the folders outside the project it links to, one per line. Watched along with it. */
    folderLinks: '',
  }),

  getters: {
    getConfig: (state) => state.configFile,
    separators: (state) => state.configFile.separators ?? [],
    tags: (state) => state.configFile.tags ?? [],
    sortMode: (state) => normalizeSortMode(state.configFile.settings?.sortMode),
    visibleFiles: (state) => state.filteredFiles,
    canUndo: (state) => state.undoStack.length > 0,
    canRedo: (state) => state.redoStack.length > 0,
    /**
     * The folder of the open project when it is a folder project: its tabs
     * and sounds are the folders and files in `sounds` there. Null for any
     * other project, and in the web UI, which has no disk of its own.
     */
    folderRoot: (state): string | null =>
      !isRemote && state.projectMeta.folderSync && state.currentProjectPath
        ? dirOf(state.currentProjectPath)
        : null,
  },

  actions: {
    // ── Undo / redo ───────────────────────────────────────────────────────────
    /** Copy of the live board, tagged with a fresh history id. */
    takeSnapshot(): ProjectConfig {
      const snap = frozenCopy(this.configFile)
      snap._hid = ++this._hidSeq
      return snap
    },

    /** Snapshot current config before a tracked mutation. Clears redo. */
    pushBeforeChange() {
      if (this._historySuspended) return
      this.undoStack.push(this.takeSnapshot())
      if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift()
      this.redoStack = []
    },

    /** One undo step per color-wheel drag. Ticks closer than COLOR_BURST_MS skip. */
    pushColorHistory() {
      const now = Date.now()
      if (now - this._colorBurstAt < COLOR_BURST_MS) {
        this._colorBurstAt = now
        return
      }
      this._colorBurstAt = now
      this.pushBeforeChange()
    },

    clearHistory() {
      this.undoStack = []
      this.redoStack = []
    },

    applySnapshot(snap: ProjectConfig) {
      this._historySuspended = true
      try {
        const next = clone(snap)
        delete next._hid
        // History may come from disk or an older build: never trust its shape.
        sanitizeConfig(next)
        // Folding a group is not a step of its own, so undo leaves it alone.
        const folded = new Map((this.configFile.separators ?? []).map((s) => [s.id, !!s.collapsed]))
        for (const sep of next.separators) {
          if (!folded.has(sep.id)) continue
          if (folded.get(sep.id)) sep.collapsed = true
          else delete sep.collapsed
        }
        this.configFile = next
        this.normalizeIndexes()
        this.applyBoardFilter()
        this.noteIntentionalEmpty()
        this.writeConfig()
      } finally {
        this._historySuspended = false
      }
    },

    undo() {
      if (!this.undoStack.length) return false
      this.redoStack.push(this.takeSnapshot())
      this.applySnapshot(this.undoStack.pop()!)
      return true
    },

    redo() {
      if (!this.redoStack.length) return false
      this.undoStack.push(this.takeSnapshot())
      this.applySnapshot(this.redoStack.pop()!)
      return true
    },

    // ── Project lifecycle ─────────────────────────────────────────────────────
    /**
     * Opens a project file and makes it the board on screen.
     *
     * Waits for operations already under way (a save of the previous project
     * finishes first). Nothing in the store changes until the project has been
     * read completely: a file that cannot be opened leaves the current project
     * exactly as it was. Throws when the file cannot be read; it is never
     * replaced by a backup here (see `openProjectFlow` for that decision).
     *
     * `create`: a new project is being made at this path, so no file being
     * there is expected. Otherwise a missing file is an error.
     *
     * Unsaved changes are the caller's business (`settleUnsavedChanges`).
     * The board stays usable while they are saved and while the other
     * project loads, though. When it holds unsaved changes at the moment it
     * would be replaced, the open stops with `EDITED_DURING_OPEN` instead of
     * dropping them. `discardEdits` says dropping them is what the user
     * asked for (reloading the project from disk).
     *
     * `saveTo`: what gets opened is a new folder project at `target`, made
     * from the project at `dbAbsPath`. That one is only read. Its sounds are
     * copied into the new folder, or with `link` get links there. The new
     * folder is filled before anything in the store changes; when that fails
     * or is cancelled it is removed again and the project that was open stays
     * open.
     *
     * `folder`: the project becomes a folder project where it is.
     */
    openProject(dbAbsPath: string, opts: OpenOptions = {}): Promise<void> {
      const edits = this._dirtySeq
      return runProjectOp('open', () => this.openNow(dbAbsPath, { ...opts, edits }))
    },

    /**
     * `openProject` without the queue. Order matters: read without writing,
     * make the project work on THIS machine (find moved sounds next to the
     * project file, unpack embedded audio), swap everything in at once, and
     * only then write back what had to be repaired, in a single save.
     */
    async openNow(dbAbsPath: string, opts: OpenOptions & { edits?: number } = {}) {
      const report = emptyOpenReport()
      const previous = this.currentProjectPath
      const edits = opts.edits ?? this._dirtySeq
      const loaded = await loadProject(dbAbsPath, { create: opts.create })

      let config = loaded.config
      if (!loaded.isNew && shouldRestoreClearedBoard(config.files.length, loaded.marker)) {
        const restored = await this.recoverEmptyBoard(dbAbsPath)
        if (restored) {
          config = restored.config
          report.recovered = restored.source
        }
      }
      if (!config.tags) config.tags = []
      // The board as found on disk. The first save of the session stores it
      // as a recovery snapshot (and, for an old file, as its pre-upgrade state).
      const found = frozenCopy(config)
      const meta: ProjectMeta = { ...defaultMeta(), ...loaded.meta }
      // A new project made as a folder project. Its sounds are files next to
      // it and its images are in `gifs` there, so nothing is stored inside,
      // and there is nothing to ask about on the first save.
      const newFolder = !!opts.folder && loaded.isNew && !isRemote
      const wasFolder = !!meta.folderSync
      const convert = isRemote || newFolder
        ? null
        : opts.saveTo ?? (opts.folder && !wasFolder ? { target: dbAbsPath, link: false } : null)
      const embedded = !!meta.embedAudio
      if (newFolder || convert) Object.assign(meta, FOLDER_META)

      // Undo/redo come back with the project. After a recovery the stored
      // history describes a different board, so it is dropped.
      const history = report.recovered
        ? { undo: [], redo: [], sizes: new Map<number, number>() }
        : loaded.history
      const undo = history.undo.slice(-MAX_HISTORY).map((snap) => markRaw(snap))
      const redo = history.redo.slice(-MAX_HISTORY).map((snap) => markRaw(snap))
      const stored = new Map(history.sizes)

      let unpackedNow = new Set<string>()
      if (!isRemote) {
        try {
          reportProjectPhase('locating')
          // A soundboard ZIP that was unpacked by hand names its sounds
          // relative to the project file.
          if (convert) resolveImportedPaths(config, dirOf(dbAbsPath))
          const moved = await locateMovedSounds(config, dbAbsPath)
          remapPaths(moved, config, [...undo, ...redo], stored)
          report.relinked = moved.size
          if (embedded) {
            reportProjectPhase('unpacking')
            // Sounds found by path are not unpacked a second time.
            const located = new Set(moved.values())
            const unpacked = await unpackEmbeddedSounds(
              config,
              dbAbsPath,
              meta.projectId,
              config.files.filter((f) => f.id && located.has(f.path)).map((f) => f.id),
            )
            remapPaths(unpacked, config, [...undo, ...redo], stored)
            report.extracted = unpacked.size
            unpackedNow = new Set(unpacked.values())
          }
        } catch (e) {
          // The only copy of a sound may be the one inside the file.
          if (convert) throw e
          console.error('Failed to resolve sound locations', e)
        }
      }

      const stopIfEdited = () => {
        if (previous && !opts.discardEdits && (this.dirty || this._dirtySeq !== edits)) {
          throw new Error(EDITED_DURING_OPEN)
        }
      }

      // The board of the project still open stays usable all along: while
      // the caller saved it, and while this one loaded. The swap would drop a
      // change made in that time, unsaved and unasked. Nothing was replaced
      // so far: stop here.
      stopIfEdited()

      const path = convert?.target ?? dbAbsPath
      const elsewhere = !sameFilePath(path, dbAbsPath)
      const root = dirOf(path)
      let undoFolder: (() => Promise<void>) | null = null
      let folderError: string | null = null
      let newIds = false
      if (convert) {
        newIds = ensureSoundIds(config.files)
        normalizeBoardIndexes(config)
        if (elsewhere) await claimProjectFolder(root)
        undoFolder = async () => {
          endFolderSession()
          if (elsewhere) {
            forgetProject(path)
            await releaseProjectFolder(root)
          }
        }
        try {
          folderError = await runCopy(() => fillProjectFolder({
            root,
            board: config,
            kept: [...undo, ...redo, found],
            link: convert.link,
            unpacked: unpackedNow,
            gifsFrom: wasFolder ? dirOf(dbAbsPath) : null,
            remap: (moved) => remapPaths(moved, config, [...undo, ...redo, found], stored),
            historyChanged: (entry) => { if (entry._hid != null) stored.delete(entry._hid) },
          }))
          // Last, so a folder that is only half there is no project yet.
          if (elsewhere) await copyProject(dbAbsPath, path)
          stopIfEdited()
        } catch (e) {
          await undoFolder()
          throw e
        }
      }
      const before = convert ? this.captureSession() : null

      reportProjectPhase('finishing')
      // ── The swap: one synchronous block, so nothing ever sees half of it. ──
      // From here on saves are checked against the file as it was just read.
      if (!elsewhere) adoptLoadedProject(dbAbsPath, loaded)
      revokeAllGifUrls()
      this.cancelPersistTimer()
      // A folder that was just filled goes on with the session that filled it.
      if (!convert) endFolderSession()
      unpackedFiles = convert ? new Set() : unpackedNow
      this.folderSyncError = folderError
      this.folderUnreadable = false
      this.folderLinks = ''
      this._sessionId = ++sessionCounter
      this.configFile = config
      this.projectMeta = meta
      this.currentProjectPath = path
      this.openingSnapshot = found
      this.undoStack = undo
      this.redoStack = redo
      // What a copy holds of the undo history is not known for sure: all of it is sent.
      storedHistory = elsewhere ? new Map() : stored
      this._hidSeq = Math.max(0, ...history.sizes.keys())
      this.missingPaths = []
      this.saveError = null
      this.saveConflict = false
      this.lastSaveReport = null
      // A project that does not exist yet has no sounds an empty board could
      // wipe out.
      this._allowEmptyPersist = loaded.isNew
      // After a recovery the file on disk holds the lost board. Copying it
      // over `.bak` would destroy the very backup the board was read from.
      // A copy has no earlier state to back up either.
      this._sessionSaved = !!report.recovered || elsewhere
      this.normalizeIndexes()
      const idsChanged = ensureSoundIds(this.configFile.files) || newIds
      const volumeMigrated = ensurePerSoundVolume(this.configFile)
      this.normalizeFilterSettings()
      this.applyBoardFilter()
      this._savedUndo = [...undo]
      this._savedRedo = [...redo]
      this._savedSeq = this._changeSeq
      this._dirtySeq = this._changeSeq
      this.dirty = false
      // ── End of the swap. ──

      // A folder project takes over what changed in its folder while it was
      // closed. This reads the folder; the save below writes what it found.
      let folderChanged = false
      if (this.folderRoot && !convert) {
        try {
          if (newFolder) {
            const { invoke } = await import('@tauri-apps/api/core')
            await invoke('folder_init', { root: this.folderRoot })
          }
          folderChanged = await this.syncFolderNow({ scan: true })
        } catch (e) {
          console.error('Failed to sync the project folder', e)
        }
      }

      const outdated = !loaded.isNew && loaded.formatVersion !== PROJECT_FORMAT_VERSION
      report.upgraded = outdated && config.files.length > 0
      const repaired = !!report.recovered || report.relinked > 0 || report.extracted > 0
      // A new folder project is written at once: the file is what makes the
      // folder a project the next time someone picks it.
      if (repaired || outdated || idsChanged || volumeMigrated || folderChanged || newFolder || convert) {
        try {
          await this.saveNow()
        } catch (e) {
          if (before && undoFolder) {
            // The new project is not there: back to the one that was open.
            await undoFolder()
            before()
            throw e
          }
          // The project is open and usable; what is on screen differs from
          // the file until a save goes through. Counted as a change, so the
          // next save writes it and autosave tries again.
          console.error('Failed to write back the opened project', e)
          if (!isProjectChanged(e)) this.saveError = e instanceof Error ? e.message : String(e)
          this.schedulePersist()
        }
      } else {
        this.openingSnapshot = frozenCopy(this.configFile)
      }
      this.lastOpenReport = report

      void this.warmSoundMeta()
      if (normalizeSortMode(this.configFile.settings.sortMode) === 'duration') {
        void this.warmDurations()
      }
    },

    /**
     * The file opens but holds no sounds although the last save expected some
     * (an interrupted save by a build without atomic saves). Look for the board
     * in the in-file snapshots, then in the backup files next to the project.
     * Every source is only read.
     */
    async recoverEmptyBoard(
      dbAbsPath: string,
    ): Promise<{ config: ProjectConfig; source: 'snapshot' | 'backup' } | null> {
      try {
        const snap = await readProject(dbAbsPath, (d) => loadLatestSnapshot(d))
        if (snap?.files.length) return { config: snap, source: 'snapshot' }
      } catch (e) {
        console.error('Failed to read project snapshots', e)
      }
      const candidates = [dbAbsPath + '.bak', dbAbsPath.replace(/\.sninja$/i, '.restored.sninja')]
      try {
        const { invoke } = await import('@tauri-apps/api/core')
        for (const source of candidates) {
          if (source === dbAbsPath) continue
          if (!(await invoke<boolean>('path_exists_abs', { path: source }))) continue
          try {
            const loaded = await loadProject(source)
            if (loaded.config.files.length) return { config: loaded.config, source: 'backup' }
          } catch (e) {
            console.error('Backup unreadable', source, e)
          }
        }
      } catch (e) {
        console.error('Failed to restore project from backup', e)
      }
      return null
    },

    async validateSoundPaths() {
      const paths = this.configFile.files.map((f) => f.path).filter(Boolean)
      this.missingPaths = []
      if (!paths.length) return
      const { invoke } = await import('@tauri-apps/api/core')
      const exists = await invoke<boolean[]>('paths_exist_abs', { paths })
      this.missingPaths = paths.filter((_, i) => !exists[i])
    },

    /**
     * Loads config into a project file (used by JSON import/migration). With
     * `dbAbsPath` the board becomes a new project there; the save is refused
     * if a project already exists at that path. `folder` makes it a folder
     * project, with the sounds copied in or (`link`) linked there.
     */
    importConfig(
      config: ProjectConfig,
      dbAbsPath?: string,
      opts: { folder?: { link: boolean } } = {},
    ): Promise<void> {
      return runProjectOp('import', () => this.importNow(config, dbAbsPath, opts))
    },

    /**
     * Notes everything that describes the open project. The function returned
     * puts it back, for when the project that was to take its place could not
     * be written.
     */
    captureSession(): () => void {
      const was = {
        currentProjectPath: this.currentProjectPath,
        projectMeta: this.projectMeta,
        configFile: this.configFile,
        openingSnapshot: this.openingSnapshot,
        undoStack: this.undoStack,
        redoStack: this.redoStack,
        _savedUndo: this._savedUndo,
        _savedRedo: this._savedRedo,
        _sessionSaved: this._sessionSaved,
        _allowEmptyPersist: this._allowEmptyPersist,
        saveConflict: this.saveConflict,
        lastSaveReport: this.lastSaveReport,
        missingPaths: this.missingPaths,
        saveError: this.saveError,
        folderSyncError: this.folderSyncError,
        folderUnreadable: this.folderUnreadable,
        folderLinks: this.folderLinks,
        // The same project as before, so what was under way for it goes on.
        _sessionId: this._sessionId,
      }
      const dirty = this.dirty
      // Housekeeping (cached durations, sizes) waiting for the next save.
      const silentPending = this._changeSeq !== this._savedSeq
      const stored = storedHistory
      const unpacked = unpackedFiles
      return () => {
        Object.assign(this, was)
        storedHistory = stored
        unpackedFiles = unpacked
        this.normalizeFilterSettings()
        this.applyBoardFilter()
        this._savedSeq = silentPending ? this._changeSeq - 1 : this._changeSeq
        this._dirtySeq = this._changeSeq
        this.dirty = false
        // What was unsaved before is unsaved still, and autosave owes it a save.
        if (dirty) this.schedulePersist()
      }
    },

    /**
     * `importConfig` without the queue. `replace`: the user picked the path
     * to save to, and whatever is there may be written over.
     *
     * When the new project cannot be written, the one that was open stays
     * open as it was. Otherwise the board would sit on a path it was never
     * saved to, possibly that of someone else's project.
     */
    async importNow(
      config: ProjectConfig,
      dbAbsPath?: string,
      opts: { replace?: boolean; folder?: { link: boolean } } = {},
    ) {
      this.cancelPersistTimer()
      const before = dbAbsPath ? this.captureSession() : null
      if (dbAbsPath) {
        if (opts.replace) forgetProject(dbAbsPath)
        else expectNewProject(dbAbsPath)
        endFolderSession()
        this._sessionId = ++sessionCounter
        this.currentProjectPath = dbAbsPath
        this.projectMeta = { ...defaultMeta(), ...(opts.folder ? FOLDER_META : {}) }
        this._sessionSaved = false
        this.saveConflict = false
        // Nothing of the project that was open belongs to this one: not its
        // board (it would be stored as this file's recovery snapshot and be
        // what Discard returns to), not its history.
        this.openingSnapshot = null
        this._savedUndo = []
        this._savedRedo = []
        this.lastSaveReport = null
      }
      this.configFile = {
        settings: config.settings,
        tabList: config.tabList ?? [],
        files: config.files ?? [],
        separators: config.separators ?? [],
        tags: config.tags ?? [],
        ...(config.extraSettings ? { extraSettings: config.extraSettings } : {}),
      }
      sanitizeConfig(this.configFile, { resetActive: true })
      mergeTabsFromUsage(this.configFile)
      healFolderTabMembership(this.configFile)
      ensureSoundIds(this.configFile.files)
      ensurePerSoundVolume(this.configFile)
      this.normalizeIndexes()
      this.normalizeFilterSettings()
      this.applyBoardFilter()
      this.clearHistory()
      storedHistory = new Map()
      this.noteIntentionalEmpty()
      this.markUnsaved()
      try {
        if (dbAbsPath && opts.folder) {
          const root = dirOf(dbAbsPath)
          const { invoke } = await import('@tauri-apps/api/core')
          await invoke('folder_init', { root })
          beginFolderSession(root, { fresh: true })
          if (opts.folder.link) linkOnImport(root, this.configFile.files.map((f) => f.path))
          await runCopy(() => this.syncFolderNow({ strict: true }))
        }
        await this.saveNow({ fresh: !!dbAbsPath })
      } catch (e) {
        if (before && dbAbsPath) {
          forgetProject(dbAbsPath)
          endFolderSession()
          before()
        }
        throw e
      }
    },

    /**
     * Goes back to the board of the last save (or, before the first one, the
     * board as opened). Nothing is written: that board is what the file holds.
     * A save that is still running finishes first, and its board is the one
     * this returns to.
     *
     * After a refused save (`saveConflict`) the file holds another program's
     * version instead. The conflict stays open, and the next save asks.
     */
    discardChanges(): Promise<void> {
      return runProjectOp('discard', async () => {
        if (!this.openingSnapshot) return
        this.cancelPersistTimer()
        this.configFile = clone(this.openingSnapshot)
        this.normalizeIndexes()
        this.normalizeFilterSettings()
        this.applyBoardFilter()
        // Back to the history that belongs to the saved board, so undo/redo
        // keep matching what is on disk.
        this.undoStack = [...this._savedUndo]
        this.redoStack = [...this._savedRedo]
        this._savedSeq = this._changeSeq
        this._dirtySeq = this._changeSeq
        this.dirty = false
        // A folder project carried the dropped changes out on disk already:
        // files go back to where the saved board has them.
        if (this.folderRoot) {
          await this.syncFolderNow().catch((e) => console.error('Failed to sync the project folder', e))
        }
      })
    },

    setCurrentProjectPath(p: string | null) {
      this.currentProjectPath = p
    },

    /** Autosave preference from the app settings. */
    setAutosave(enabled: boolean, intervalSec = 0) {
      this.autosave = !!enabled
      this.autosaveIntervalSec = Number.isFinite(intervalSec) && intervalSec > 0 ? Math.round(intervalSec) : 0
      if (this._persistTimer) {
        clearTimeout(this._persistTimer)
        this._persistTimer = null
      }
      if (this.autosave && this.dirty) this.schedulePersist()
    },

    /** Whether sound files / GIFs are stored inside the project file. */
    setSaveOptions(opts: { embedAudio: boolean; embedGifs: boolean }) {
      // A folder project has its sounds and images next to it, always.
      if (this.projectMeta.folderSync) return
      this.projectMeta = {
        ...this.projectMeta,
        embedAudio: !!opts.embedAudio,
        embedGifs: !!opts.embedGifs,
        saveOptionsSet: true,
      }
    },

    // ── Persistence ───────────────────────────────────────────────────────────
    /** Remember a user clear so the next save may persist zero sounds. */
    noteIntentionalEmpty() {
      if ((this.configFile.files?.length ?? 0) === 0) this._allowEmptyPersist = true
    },

    cancelPersistTimer() {
      if (!this._persistTimer) return
      clearTimeout(this._persistTimer)
      this._persistTimer = null
    },

    /** The board differs from the file, without a change the user made. */
    markUnsaved() {
      this._changeSeq++
      this._dirtySeq = this._changeSeq
      this.dirty = true
    },

    /**
     * Note a change. With autosave on this schedules a save: right away
     * (debounced) or, with an interval, at most once per interval. With
     * autosave off the project just becomes "unsaved".
     *
     * `silent` is for housekeeping the user did not do (cached durations, file
     * sizes): it is written with the next save but never causes one, so a
     * project that is only opened and looked at stays untouched on disk.
     */
    schedulePersist(opts?: { silent?: boolean }) {
      this._changeSeq++
      if (opts?.silent) return
      this._dirtySeq = this._changeSeq
      this.dirty = true
      // A save that was refused because the file changed elsewhere would be
      // refused again: wait for the user's decision instead of asking twice.
      if (!this.autosave || this.saveConflict) return
      const interval = this.autosaveIntervalSec > 0
      // Interval mode: the first change starts the clock, later ones ride along.
      if (interval && this._persistTimer) return
      this.cancelPersistTimer()
      this._persistTimer = setTimeout(() => {
        this._persistTimer = null
        this.persistNow({ background: true }).catch((e) => {
          console.error('Failed to persist project', e)
          if (!isProjectChanged(e)) this.saveError = e instanceof Error ? e.message : String(e)
        })
      }, interval ? this.autosaveIntervalSec * 1000 : AUTOSAVE_DEBOUNCE_MS)
    },

    /** Public compat alias — rebuilds the filtered board, then schedules a save. */
    writeConfig(opts?: { silent?: boolean }) {
      this.applyBoardFilter()
      this.schedulePersist(opts)
    },

    /**
     * Saves the project. Resolves when a save that contains the board as it
     * is at the time of this call has reached the disk.
     *
     * Only one save runs at a time. Calls made while one runs share a single
     * follow-up save. Saves also wait for other project operations, so a save
     * asked for while another project is being opened writes that project,
     * to its own file.
     *
     * - `progress`: have the backend report progress (manual saves show a bar).
     * - `force`: write even though the file was changed outside the app.
     * - `background`: an autosave; skipped when there is nothing new to write.
     */
    async persistNow(opts: SaveRequest = {}): Promise<void> {
      if (isRemote) {
        this.dirty = false
        return
      }
      this.cancelPersistTimer()
      if (!this.currentProjectPath) {
        throw new Error('No project database is open.')
      }
      return saveGateFor(this).request(opts)
    },

    /**
     * Writes the project to disk now, as one atomic transaction: board,
     * project options, undo/redo history and (first save of a session) a
     * recovery snapshot. On failure the file is left exactly as it was.
     *
     * Not queued: call it from inside a project operation, `persistNow`
     * from everywhere else.
     *
     * Everything that gets written is copied in one synchronous step. The
     * board on screen is not touched and may keep changing while the save
     * runs; those changes stay "unsaved" and go out with the next save.
     */
    async saveNow(opts: SaveRequest = {}): Promise<void> {
      if (isRemote) {
        this.dirty = false
        return
      }
      const version = await appVersion()
      const path = this.currentProjectPath
      if (!path) throw new Error('No project database is open.')
      if (opts.background && (this.saveConflict || this._changeSeq === this._savedSeq)) return
      this.cancelPersistTimer()

      // A folder project first carries the board out on disk (files moved to
      // the folder of their tab, deleted ones to the trash), so the file is
      // written with the paths the sounds really have. Costs nothing when the
      // board asks for no change. A folder that cannot be reached right now
      // does not keep the project from being saved.
      if (this.folderRoot) {
        await this.syncFolderNow().catch((e) => console.error('Failed to sync the project folder', e))
        if (this.currentProjectPath !== path) return
      }

      // ── The snapshot: no `await` until the end of this block. ──
      const session = this._sessionId
      const seq = this._changeSeq
      const board = clone(this.configFile)
      delete board._hid
      sanitizeConfig(board)
      // Remember where each sound sits relative to the project file, so the
      // project still finds it after moving to another machine.
      const dir = dirOf(path)
      for (const f of board.files) {
        const rel = toRelativePath(f.path, dir)
        if (rel) f.relPath = rel
        else delete f.relPath
      }
      if (!this.projectMeta.projectId) {
        this.projectMeta = { ...this.projectMeta, projectId: newProjectId() }
      }
      const meta: ProjectMeta = { ...this.projectMeta }
      for (const snap of [...this.undoStack, ...this.redoStack]) {
        if (snap._hid == null) snap._hid = ++this._hidSeq
      }
      const undo = [...this.undoStack]
      const redo = [...this.redoStack]
      // After a conflict the file is someone else's version: what it holds of
      // the undo history is unknown, so every entry is sent again.
      const stored = this.saveConflict || opts.force ? new Map<number, number>() : storedHistory
      const allowEmpty = this._allowEmptyPersist && board.files.length === 0
      const firstOfSession = !this._sessionSaved
      const before = firstOfSession && this.openingSnapshot?.files?.length ? this.openingSnapshot : null
      // ── End of the snapshot. ──

      this.saving = true
      try {
        let sizes = stored
        const { report } = await commitProject(path, async (d) => {
          if (opts.fresh) await d.execute('DELETE FROM snapshots')
          await saveConfig(d, board, { ...(allowEmpty ? { allowEmpty: true } : {}), appVersion: version })
          // History entries may bring a button background back on undo: keep those images.
          const keep = new Set<string>()
          for (const config of [board, ...undo, ...redo]) {
            for (const f of config.files ?? []) if (f.gifId) keep.add(f.gifId)
          }
          await gcOrphanGifs(d, [...keep])
          await saveMeta(d, meta)
          sizes = await saveHistory(d, undo, redo, stored)
          if (before) await saveSnapshot(d, before, 'session', version)
        }, {
          embedAudio: meta.embedAudio,
          embedGifs: meta.embedGifs,
          ...(meta.folderSync ? { gifsBeside: true } : {}),
          // Overwriting another program's version keeps a copy of that one.
          backup: firstOfSession || !!opts.force,
          ...(opts.progress ? { progress: true } : {}),
          ...(opts.force ? { force: true } : {}),
        })
        // Another project took over while this was written: nothing here
        // describes it.
        if (this._sessionId !== session) return
        storedHistory = sizes
        this._sessionSaved = true
        this.lastSaveReport = report
        this.savesDone++
        // Exactly what the file holds now.
        this.openingSnapshot = markRaw(board)
        this._savedUndo = undo
        this._savedRedo = redo
        this._savedSeq = seq
        // A change that arrived while the save ran is still unsaved.
        this.dirty = this._dirtySeq > seq
        if (this._changeSeq === seq) this._allowEmptyPersist = false
        this.saveError = null
        this.saveConflict = false
      } catch (e) {
        console.error('Failed to persist project', e)
        // A save that was to create the file is refused when a project turned
        // up at its path. That is no change to this board's file for the user
        // to decide about; the caller goes back to where it was.
        if (this._sessionId === session && isProjectChanged(e) && !opts.fresh) {
          this.saveConflict = true
          this.conflictCount++
        }
        throw e
      } finally {
        this.saving = false
      }
    },

    /**
     * Save As: copy the project file (images, stored audio and history come
     * along), switch to the copy, then write the current board into it. The
     * original keeps the state of its last save.
     *
     * When the copy cannot be written, the project that was open stays the
     * open one: later saves must not go to a file the user never got. When
     * the original is gone from disk, the board is written into the new file
     * as it is in memory.
     *
     * `toFolder` makes a folder project of a project that is none: the
     * sounds are copied into the folder of `dbAbsPath` (with `link` they
     * stay where they are and get links there), the images go to `gifs`.
     * The folder must be new or empty: two projects never share one. While
     * sounds are copied the user can cancel (`cancelCopy`); then, and when
     * anything fails, the folder is removed again.
     * `dbAbsPath` may be the open project's own path: it is converted where
     * it is. Files are only ever copied, so the sounds as they were stay.
     */
    saveAs(
      dbAbsPath: string,
      options?: { embedAudio: boolean; embedGifs: boolean },
      opts: { progress?: boolean; toFolder?: { link: boolean } } = {},
    ): Promise<void> {
      return runProjectOp('saveAs', async () => {
        const { ensureProjectParentDir, removeInvalidProjectPlaceholder } = await import('~/utils/projects')
        await ensureProjectParentDir(dbAbsPath)
        await removeInvalidProjectPlaceholder(dbAbsPath)

        const save: SaveRequest = { progress: opts.progress }
        const src = this.currentProjectPath
        if (!src) {
          await this.importNow(clone(this.configFile), dbAbsPath, {
            replace: true,
            ...(opts.toFolder && !isRemote ? { folder: opts.toFolder } : {}),
          })
          if (options) {
            this.setSaveOptions(options)
            await this.saveNow(save)
          }
          return
        }

        const convert = !!opts.toFolder && !this.projectMeta.folderSync && !isRemote
        const same = sameFilePath(src, dbAbsPath)
        if (same && !convert) {
          if (options) this.setSaveOptions(options)
          await this.saveNow(save)
          return
        }

        // A folder project saved into another folder becomes a project of
        // its own there: every sound and image is copied over.
        const newFolder = convert || (!!this.folderRoot && !sameFilePath(dirOf(src), dirOf(dbAbsPath)))
        const ownRoot = newFolder && !sameFilePath(dirOf(src), dirOf(dbAbsPath)) ? dirOf(dbAbsPath) : null
        if (ownRoot) await claimProjectFolder(ownRoot)

        let copied = true
        if (!same) try {
          await copyProject(src, dbAbsPath)
        } catch (e) {
          // Deleted, moved or never saved: there is nothing to copy, but the
          // board in memory is complete. A source that is there and cannot be
          // copied (locked, damaged) is an error.
          if (await projectFileExists(src).catch(() => true)) {
            if (ownRoot) await releaseProjectFolder(ownRoot)
            throw e
          }
          copied = false
          forgetProject(dbAbsPath)
        }
        const before = {
          meta: this.projectMeta,
          sessionSaved: this._sessionSaved,
          stored: storedHistory,
          conflict: this.saveConflict,
          allowEmpty: this._allowEmptyPersist,
        }
        if (!same) {
          this.currentProjectPath = dbAbsPath
          // A copy is new: it has no earlier state to back up. A file written
          // from scratch may replace one that was there, which is backed up.
          this._sessionSaved = copied
          // Another program may have saved the original since it was read
          // here, so what the new file holds of the undo history is not known:
          // all of it is sent again.
          storedHistory = new Map()
          this.saveConflict = false
          if (!copied && this.configFile.files.length === 0) this._allowEmptyPersist = true
        }
        if (options) this.setSaveOptions(options)
        try {
          if (newFolder) {
            const root = dirOf(dbAbsPath)
            const { invoke } = await import('@tauri-apps/api/core')
            await invoke('folder_init', { root })
            if (convert) {
              // Images this project keeps in the app's library move in with
              // it. Those stored inside the file are written out by the save.
              const ids = new Set<string>()
              for (const board of [this.configFile, ...this.keptBoards()]) {
                for (const f of board.files ?? []) if (f.gifId) ids.add(f.gifId)
              }
              await invoke('folder_adopt_gifs', { root, ids: [...ids] })
              this.projectMeta = { ...this.projectMeta, ...FOLDER_META }
            } else {
              await invoke('folder_copy_gifs', { fromRoot: dirOf(src), toRoot: root })
            }
            beginFolderSession(root, { fresh: true })
            if (convert && opts.toFolder?.link) {
              linkOnImport(root, this.configFile.files.map((f) => f.path).filter((path) => !unpackedFiles.has(path)))
            }
            folderMoves = new Map()
            await runCopy(() => this.syncFolderNow({ strict: true }))
          }
          await this.saveNow({ ...save, fresh: !copied })
          folderMoves = null
        } catch (e) {
          if (newFolder) {
            // The board points at the copies by now. Back to the files of
            // the project that stays open; the folder made for them goes.
            const back = new Map([...(folderMoves ?? [])].map(([from, to]) => [to, from]))
            folderMoves = null
            endFolderSession()
            remapPaths(back, this.configFile, this.keptBoards(), storedHistory)
            this.applyBoardFilter()
            if (ownRoot) await releaseProjectFolder(ownRoot)
          }
          this.currentProjectPath = src
          this.projectMeta = before.meta
          this._sessionSaved = before.sessionSaved
          storedHistory = before.stored
          this.saveConflict = before.conflict
          this._allowEmptyPersist = before.allowEmpty
          if (!same) forgetProject(dbAbsPath)
          // Still unsaved, and the save that failed took the autosave timer.
          if (this.dirty && this.autosave && !this.saveConflict) this.schedulePersist()
          throw e
        }
      })
    },

    // ── Folder projects ───────────────────────────────────────────────────────
    /** Every copy of the board that is kept besides the one on screen. */
    keptBoards(): ProjectConfig[] {
      const all = new Set<ProjectConfig>([
        ...this.undoStack, ...this.redoStack, ...this._savedUndo, ...this._savedRedo,
      ])
      if (this.openingSnapshot) all.add(this.openingSnapshot)
      return [...all]
    },

    /**
     * Brings a folder project and its folder together, as a project
     * operation of its own: what the board changed is carried out on disk,
     * and with `scan` what changed in the folder is taken over into the
     * board. Does nothing for a project that is not a folder project.
     */
    syncFolder(opts: { scan?: boolean } = {}): Promise<void> {
      if (!this.folderRoot) return Promise.resolve()
      return runProjectOp('sync', async () => {
        await this.syncFolderNow(opts)
      })
    },

    /**
     * `syncFolder` without the queue: call it from inside a project
     * operation. Resolves true when the board is different afterwards (a
     * sound was added, removed or moved), which is then waiting to be saved.
     *
     * `strict`: the folder is being filled for a new project. Throws when it
     * cannot be read or a sound of the board did not make it.
     */
    async syncFolderNow(opts: { scan?: boolean; strict?: boolean } = {}): Promise<boolean> {
      const root = this.folderRoot
      if (!root) return false
      const session = this._sessionId
      const host: SyncHost = {
        board: () => this.configFile,
        history: () => this.keptBoards(),
        remap: (moved) => {
          remapPaths(moved, this.configFile, this.keptBoards(), storedHistory)
          this.missingPaths = this.missingPaths.map((p) => moved.get(p) ?? p)
          this.applyBoardFilter()
          // The file has to learn the new paths, but nobody asked for a save.
          this._changeSeq++
        },
        historyChanged: (entry) => {
          if (entry._hid != null) storedHistory.delete(entry._hid)
        },
        boardChanged: () => {
          this.normalizeIndexes()
          this.writeConfig()
          void this.warmSoundMeta()
        },
      }
      const ids = opts.strict ? this.configFile.files.map((f) => f.id) : []
      const paths = opts.strict ? this.configFile.files.map((f) => f.path) : []
      const report = await syncFolder(root, host, { scan: opts.scan })
      if (this._sessionId !== session) return false
      if (folderMoves) for (const [from, to] of report.moved) folderMoves.set(from, to)
      this.folderLinks = linkedFolders().join('\n')
      this.folderUnreadable = report.unreadable
      if (!opts.strict) this.folderSyncError = report.unreadable ? null : (report.errors[0] ?? null)
      if (opts.strict) {
        checkFilled(report, ids, this.configFile)
        this.folderSyncError = await fillProblem(report, root, paths)
      }
      return report.changed || report.moved.size > 0
    },

    /**
     * Folder project: the sounds at `paths`, which are about to be added to
     * the board, get a link in the project folder. Without this they are
     * copied in.
     */
    linkOnImport(paths: string[]) {
      if (this.folderRoot) linkOnImport(this.folderRoot, paths)
    },

    /**
     * Folder project: links folders that are somewhere else as tabs. Each
     * gets a link in the sounds folder; its subfolders are the groups of the
     * tab, and its files stay where they are.
     */
    linkFolders(folders: { name: string; path: string }[]): Promise<void> {
      const root = this.folderRoot
      if (!root || !folders.length) return Promise.resolve()
      const session = this._sessionId
      return runProjectOp('sync', async () => {
        if (this._sessionId !== session) return
        const { invoke } = await import('@tauri-apps/api/core')
        const taken = new Set(tabFolders(this.configFile).map((t) => t.folder.toLowerCase()))
        const ops: FolderOp[] = folders.map((f) => {
          const wanted = folderName(f.name, 'Tab')
          let name = wanted
          for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${wanted} (${n})`
          taken.add(name.toLowerCase())
          return { op: 'writeLink', dir: '', target: f.path, folder: true, name }
        })
        const results = await invoke<FolderOpResult[]>('folder_apply', { root, ops })
        await this.syncFolderNow({ scan: true })
        const failed = results.find((r) => !r.ok)
        if (failed?.error) this.folderSyncError = failed.error
      })
    },

    /** Gives every sound and group a slot of its own on each tab (see `normalizeBoardIndexes`). */
    normalizeIndexes() {
      normalizeBoardIndexes(this.configFile)
    },

    // ── Settings ──────────────────────────────────────────────────────────────
    setTheme(val: string) {
      this.configFile.settings.theme = val
      this.writeConfig()
    },
    setCustomCss(val: string) {
      this.configFile.settings.customCss = val
      this.writeConfig()
    },
    setOutSource(val: string) {
      this.configFile.settings.outputSource = val
      this.writeConfig()
    },
    setStopOnRetrigger(val: boolean) {
      this.configFile.settings.stopOnRetrigger = val
      this.writeConfig()
    },
    setOverlapSounds(val: boolean) {
      this.configFile.settings.overlapSounds = val
      this.writeConfig()
    },
    setCacheConfig(maxSizeMib: number, maxEntryMib: number) {
      this.configFile.settings.cacheMaxSizeMib = maxSizeMib
      this.configFile.settings.cacheMaxEntryMib = maxEntryMib
      this.writeConfig()
    },
    setOutputVolume(val: number) {
      this.configFile.settings.outputVolume = val
      this.writeConfig()
    },

    setOutputHost(val: string) {
      this.configFile.settings.outputHost = val
      this.writeConfig()
    },
    setAsioChannels(left: number | null, right: number | null) {
      this.configFile.settings.asioLeftChannel = left ?? undefined
      this.configFile.settings.asioRightChannel = right ?? undefined
      this.writeConfig()
    },

    setUniformButtonHeight(val: boolean) {
      this.configFile.settings.uniformButtonHeight = val
      this.writeConfig()
    },
    setAllowReorder(val: boolean) {
      this.configFile.settings.allowReorder = val
      this.writeConfig()
    },
    setGifPlayOnHover(val: boolean) {
      this.configFile.settings.gifPlayOnHover = val
      this.writeConfig()
    },
    setPreloadGifs(val: boolean) {
      this.configFile.settings.preloadGifs = val
      this.writeConfig()
    },
    // Generic single-setting update — avoids a dedicated action per field.
    setSetting(key: keyof Settings, val: unknown) {
      (this.configFile.settings as Record<string, unknown>)[key] = val
      this.writeConfig()
    },
    // Bulk-apply theme color-model fields (used by builtin presets + reset).
    setThemeColors(colors: Partial<Settings>) {
      Object.assign(this.configFile.settings, colors)
      this.writeConfig()
    },

    // ── Sounds ────────────────────────────────────────────────────────────────
    /**
     * Adds sounds at the end of the board. With `group` they go into that
     * group of `tab`, an existing one or a new one, or into none (`null`).
     * A tab they name that does not exist yet is made. All of it is one step
     * to undo.
     */
    addFiles(files: SoundFile[], place?: { tab: string; group: GroupTarget; groupName?: string }) {
      this.pushBeforeChange()
      const known = new Set(boardTabNames(this.configFile))
      if (place && !known.has(place.tab)) this.configFile.tabList.push({ name: place.tab })
      const indexByPath = new Map<string, number>()
      this.configFile.files.forEach((f, i) => {
        if (f.path && !indexByPath.has(f.path)) indexByPath.set(f.path, i)
      })
      const used = new Set(this.configFile.files.map((f) => f.id).filter(Boolean))
      const now = Date.now()
      const fresh: SoundFile[] = []
      for (const f of files) {
        const path = f.path ?? ''
        const existingIdx = path ? indexByPath.get(path) : undefined
        if (existingIdx != null) {
          const existing = this.configFile.files[existingIdx]
          if (existing) mergeSoundInto(existing, f)
          continue
        }
        const next: SoundFile = {
          ...f,
          tagIds: f.tagIds ?? [],
          addedAt: f.addedAt ?? now,
          id: f.id || '',
        }
        if (!next.id) next.id = newSoundId(used)
        used.add(next.id)
        if (path) indexByPath.set(path, this.configFile.files.length + fresh.length)
        fresh.push(next)
      }
      if (fresh.length) this.configFile.files = [...this.configFile.files, ...fresh]
      dedupeSoundsByPath(this.configFile)
      this.normalizeIndexes()
      if (place) this.placeInGroup(place.tab, files.map((f) => f.path), place.group, place.groupName)
      this.applyBoardFilter()
      this.writeConfig()
      void this.warmDurations()
    },

    /**
     * Puts what the import review holds on the board.
     *
     * In a folder project the files are copied into the folder of their tab,
     * or with `link` only linked there. A linked folder that becomes a tab of
     * its own is linked as a whole: what is added to it later shows up too.
     */
    commitImportReview(review: ImportReviewState, opts: { link?: boolean } = {}) {
      if (opts.link && this.folderRoot) {
        const taken = new Set(['all', ...this.configFile.tabList.map((t) => t.name.toLowerCase())])
        const asTabs = review.folders.filter((f) => {
          const name = (f.name || '').trim()
          return f.destTab === NEW_TAB_DEST && !!name && !taken.has(name.toLowerCase())
        })
        review = { ...review, folders: review.folders.filter((f) => !asTabs.includes(f)) }
        this.linkOnImport([
          ...review.files.map((f) => f.path),
          ...review.folders.flatMap((f) => [
            ...folderRootAudio(f).map((a) => a.path),
            ...folderGroups(f).flatMap((g) => g.audio.map((a) => a.path)),
          ]),
        ])
        if (asTabs.length) {
          this.linkFolders(asTabs.map((f) => ({ name: f.name.trim(), path: f.path })))
            .catch((e) => console.error('Failed to link the folders', e))
        }
      }
      const usedPaths = new Set(this.configFile.files.map((f) => pathKey(f.path)))
      const takePath = (path: string) => {
        const key = pathKey(path)
        if (usedPaths.has(key)) return false
        usedPaths.add(key)
        return true
      }

      const makeSound = (fileName: string, path: string, destTab: string): SoundFile => {
        const tabs = destTab && destTab !== 'All' ? ['All', destTab] : ['All']
        return {
          name: audioDisplayName(fileName),
          path,
          id: '',
          volume: 1,
          tabs,
          active: false,
          index: 0,
          tabIndexes: {},
        }
      }

      const newFiles: SoundFile[] = []
      const newSeps: Separator[] = []
      const pendingTabs = new Set<string>()
      let sepSeq = 0
      const newSepId = () => `sep_${Date.now()}_${sepSeq++}_${Math.random().toString(36).slice(2, 8)}`

      const layouts = new Map<string, BoardLayout>()
      const layoutFor = (tab: string): BoardLayout => {
        let layout = layouts.get(tab)
        if (!layout) {
          layout = this.captureBoardLayout(tab)
          layouts.set(tab, layout)
        }
        return layout
      }
      const appendToEnd = (tab: string, paths: string[]) => {
        if (!paths.length) return
        const layout = layoutFor(tab)
        const lastGroup = layout.groups[layout.groups.length - 1]
        if (lastGroup) lastGroup.paths.push(...paths)
        else layout.orphans.push(...paths)
      }
      const tabExists = (name: string) =>
        name === 'All'
        || this.configFile.tabList.some((t) => t.name === name)
        || pendingTabs.has(name)

      const existingTabIgnoreCase = (name: string) => {
        const n = String(name || '').trim()
        if (!n) return null
        if (n.toLowerCase() === 'all') return 'All'
        return this.configFile.tabList.find((t) => t.name.toLowerCase() === n.toLowerCase())?.name ?? null
      }

      const folderDest = (folder: ImportReviewState['folders'][number]) => {
        const raw = folder.destTab === NEW_TAB_DEST
          ? (folder.name || '').trim() || 'All'
          : folder.destTab || 'All'
        return existingTabIgnoreCase(raw) || raw
      }

      const fileOnBoard = (path: string) =>
        this.configFile.files.find((f) => pathKey(f.path) === pathKey(path))

      const existingTabAdds: { path: string; destTab: string }[] = []
      const adoptExisting = (path: string, destTab: string, bucket: string[]) => {
        const existing = fileOnBoard(path)
        if (!existing || destTab === 'All') return
        if (existing.tabs.includes(destTab)) return
        existingTabAdds.push({ path, destTab })
        bucket.push(path)
      }

      for (const folder of review.folders) {
        const destTab = folderDest(folder)
        if (destTab !== 'All' && !tabExists(destTab)) pendingTabs.add(destTab)
      }

      for (const file of review.files) {
        if (!takePath(file.path)) continue
        const dest = tabExists(file.destTab) ? file.destTab : 'All'
        const sound = makeSound(file.fileName, file.path, dest)
        newFiles.push(sound)
        appendToEnd(dest, [sound.path])
        if (dest !== 'All') appendToEnd('All', [sound.path])
      }

      for (const folder of review.folders) {
        const destTab = folderDest(folder)
        const destLayout = layoutFor(destTab)
        const rootPaths: string[] = []
        const allPaths: string[] = []

        for (const audio of folderRootAudio(folder)) {
          if (!takePath(audio.path)) {
            adoptExisting(audio.path, destTab, rootPaths)
            continue
          }
          const sound = makeSound(audio.fileName, audio.path, destTab)
          newFiles.push(sound)
          rootPaths.push(sound.path)
          allPaths.push(sound.path)
        }

        if (rootPaths.length) {
          if (destLayout.groups.length > 0) {
            const id = newSepId()
            newSeps.push({ id, tab: destTab, position: 0, name: folder.name })
            destLayout.groups.push({ id, paths: rootPaths })
          } else {
            destLayout.orphans.push(...rootPaths)
          }
        }

        for (const group of folderGroups(folder)) {
          const paths: string[] = []
          for (const audio of group.audio) {
            if (!takePath(audio.path)) {
              adoptExisting(audio.path, destTab, paths)
              continue
            }
            const sound = makeSound(audio.fileName, audio.path, destTab)
            newFiles.push(sound)
            paths.push(sound.path)
            allPaths.push(sound.path)
          }
          if (!paths.length) continue
          const id = newSepId()
          newSeps.push({ id, tab: destTab, position: 0, name: group.name })
          destLayout.groups.push({ id, paths })
        }

        if (destTab !== 'All') appendToEnd('All', allPaths)
      }

      if (!newFiles.length && !newSeps.length && pendingTabs.size === 0 && !existingTabAdds.length) return

      this.pushBeforeChange()
      for (const { path, destTab } of existingTabAdds) {
        const file = fileOnBoard(path)
        if (!file || destTab === 'All') continue
        if (!file.tabs.includes(destTab)) file.tabs = [...file.tabs, destTab]
      }
      for (const name of pendingTabs) {
        if (!this.configFile.tabList.some((t) => t.name === name)) {
          this.configFile.tabList.push({ name })
        }
      }

      const usedIds = new Set(this.configFile.files.map((f) => f.id).filter(Boolean))
      const now = Date.now()
      const withIds = newFiles.map((f) => {
        const next = { ...f, tagIds: f.tagIds ?? [], addedAt: f.addedAt ?? now }
        if (next.id) {
          usedIds.add(next.id)
          return next
        }
        const id = newSoundId(usedIds)
        usedIds.add(id)
        return { ...next, id }
      })
      this.configFile.files = [...this.configFile.files, ...withIds]
      if (!this.configFile.separators) this.configFile.separators = []
      this.configFile.separators = [...this.configFile.separators, ...newSeps]
      for (const [tab, layout] of layouts) {
        this.applyBoardLayoutSilent(tab, layout)
      }
      this.normalizeIndexes()
      this.applyBoardFilter()
      this.writeConfig()
      void this.warmDurations()
    },

    setActiveSound({ soundindex, status }: { soundindex: number; status: boolean }) {
      const file = this.configFile.files[soundindex]
      if (!file) return
      // Playback state only. Saving on every play/stop cost a full project
      // write per click and could leave a button stored as "playing".
      file.active = status
    },

    renameSound(soundindex: number, newName: string) {
      const file = this.configFile.files[soundindex]
      if (!file) return
      this.pushBeforeChange()
      file.name = newName
      this.writeConfig()
    },

    /**
     * The sounds at `paths` that are still in the project. The actions below
     * take a list of paths, so that a change to one sound and to a whole selection is
     * the same thing and one undo step.
     */
    soundsAt(paths: readonly string[]): SoundFile[] {
      const set = new Set(paths)
      return this.configFile.files.filter((f) => set.has(f.path))
    },

    renameSounds(names: { path: string; name: string }[]) {
      const wanted = new Map(names.map((n) => [n.path, n.name]))
      const files = this.soundsAt([...wanted.keys()]).filter((f) => f.name !== wanted.get(f.path))
      if (!files.length) return
      this.pushBeforeChange()
      for (const f of files) f.name = wanted.get(f.path)!
      this.writeConfig()
    },

    setSoundVolume(paths: string[], volume: number, opts?: { history?: boolean }) {
      const next = Math.min(1, Math.max(0, volume))
      const files = this.soundsAt(paths).filter((f) => f.volume !== next)
      if (!files.length) return
      if (opts?.history !== false) this.pushBeforeChange()
      for (const f of files) f.volume = next
      this.writeConfig()
    },

    setSoundLoop(paths: string[], looping: boolean, opts?: { history?: boolean }) {
      const next = !!looping
      const files = this.soundsAt(paths).filter((f) => !!f.looping !== next)
      if (!files.length) return
      if (opts?.history !== false) this.pushBeforeChange()
      for (const f of files) f.looping = next
      this.writeConfig()
    },

    setSoundLoopByPath(path: string, looping: boolean, opts?: { history?: boolean }) {
      this.setSoundLoop([path], looping, opts)
    },

    setSoundGif(paths: string[], gifId: string | null, gifPosX = 50, gifPosY = 50) {
      const files = this.soundsAt(paths)
      if (!files.length) return
      this.pushBeforeChange()
      for (const file of files) {
        if (gifId) {
          file.gifId = gifId
          file.gifPosX = gifPosX
          file.gifPosY = gifPosY
        } else {
          delete file.gifId
          delete file.gifPosX
          delete file.gifPosY
        }
      }
      this.writeConfig()
    },

    /**
     * Stores an image in the project file and puts it on sounds, as one
     * project operation. A save removes images no sound refers to; one that
     * ran between the two steps would remove the image just stored.
     *
     * The operation may have to wait for a save or even for another project
     * to open. The sounds are therefore named by their paths, not positions,
     * and nothing is written when the project is no longer the same.
     */
    attachSoundGif(soundPaths: string[], row: GifBlobRow, gifPosX = 50, gifPosY = 50): Promise<void> {
      const session = this._sessionId
      return runProjectOp('media', async () => {
        const path = this.currentProjectPath
        if (!path) throw new Error('No project database is open.')
        if (this._sessionId !== session) throw new Error('Another project was opened in the meantime.')
        const present = () => {
          const paths = this.soundsAt(soundPaths).map((f) => f.path)
          if (!paths.length) throw new Error('The sound is no longer on the board.')
          return paths
        }
        present()
        try {
          await withProjectDb(path, (d) => upsertGifBlob(d, row))
        } catch (e) {
          // The file was changed elsewhere: the same question a refused save
          // raises, asked now and not at some later save.
          if (isProjectChanged(e)) {
            this.saveConflict = true
            this.conflictCount++
          }
          throw e
        }
        // Looked up again: the board can be rearranged while the image is written.
        this.setSoundGif(present(), row.id, gifPosX, gifPosY)
      })
    },

    /** Puts the sounds on the tab, or takes them off it when all of them are on it. */
    toggleSoundTab(paths: string[], tab: string) {
      const files = this.soundsAt(paths)
      if (!files.length) return
      this.pushBeforeChange()
      const off = files.every((f) => f.tabs.includes(tab))
      for (const f of files) {
        if (off) f.tabs = f.tabs.filter((t) => t !== tab)
        else if (!f.tabs.includes(tab)) f.tabs = [...f.tabs, tab]
      }
      this.normalizeIndexes()
      this.writeConfig()
    },

    /**
     * Swap the audio file on a button. Name, id, color, gif, tabs, volume stay.
     * Returns false when `nextPath` is already another button — `sounds.path`
     * is the primary key, so two buttons cannot share one file path.
     */
    replaceSoundPath(soundindex: number, nextPath: string): boolean {
      const file = this.configFile.files[soundindex]
      if (!file || !nextPath || file.path === nextPath) return false
      if (this.configFile.files.some((f, i) => i !== soundindex && f.path === nextPath)) return false
      this.pushBeforeChange()
      const old = file.path
      file.path = nextPath
      // Those were the old file's. Measured again once the new one is in the
      // project folder, where it has the path it keeps.
      file.durationSecs = undefined
      file.fileSize = undefined
      this.missingPaths = this.missingPaths.filter((p) => p !== old)
      this.writeConfig()
      void this.syncFolder()
        .then(() => Promise.all([this.warmSoundMeta(), this.warmDurations()]))
        .catch((e) => console.error('Failed to measure the new sound', e))
      return true
    },

    // ── Bulk (multi-select) actions, keyed by sound path ──────────────────────
    setSoundColorMany(paths: string[], color: string) {
      this.pushColorHistory()
      const set = new Set(paths)
      for (const f of this.configFile.files) {
        if (set.has(f.path)) f.color = color
      }
      this.schedulePersist()
    },

    setSoundTabsMany(paths: string[], tab: string) {
      this.pushBeforeChange()
      const set = new Set(paths)
      for (const f of this.configFile.files) {
        if (set.has(f.path) && !f.tabs.includes(tab)) f.tabs = [...f.tabs, tab]
      }
      this.normalizeIndexes()
      this.writeConfig()
    },

    /**
     * Point missing buttons at found files.
     * A destination already used by another button is skipped (returns that
     * count). Two missing files with the same name must not collapse onto
     * one path — that is SQLITE 1555 on the next save.
     */
    relinkSounds(pairs: { from: string; to: string }[]): number {
      if (!pairs.length) return 0
      this.pushBeforeChange()
      const reserved = new Set(this.configFile.files.map((f) => f.path))
      const moved = new Set<string>()
      let skipped = 0
      for (const { from, to } of pairs) {
        if (!from || !to || from === to) continue
        const file = this.configFile.files.find((f) => f.path === from)
        if (!file || moved.has(from)) {
          skipped++
          continue
        }
        if (reserved.has(to)) {
          skipped++
          continue
        }
        reserved.delete(from)
        reserved.add(to)
        file.path = to
        moved.add(from)
      }
      dedupeSoundsByPath(this.configFile)
      this.missingPaths = this.missingPaths.filter((p) => {
        if (!moved.has(p)) return true
        return this.configFile.files.some((f) => f.path === p)
      })
      this.writeConfig()
      return skipped
    },

    removeSoundsMany(paths: string[]) {
      this.pushBeforeChange()
      const set = new Set(paths)
      this.configFile.files = this.configFile.files.filter((f) => !set.has(f.path))
      this.normalizeIndexes()
      this.noteIntentionalEmpty()
      this.writeConfig()
    },

    /** Turns each chosen group of equal files into one sound (see `~/utils/duplicates`). One undo step. */
    mergeDuplicates(groups: readonly DuplicateGroup[]) {
      if (!groups.some((g) => g.merge)) return
      this.pushBeforeChange()
      mergeDuplicates(this.configFile, groups)
      this.normalizeIndexes()
      this.writeConfig()
    },

    reorderSounds(draggedIdx: number, targetIdx: number, tab: string) {
      const files = this.configFile.files
      const dragged = files.find((f) => f.tabs.includes(tab) && f.index === draggedIdx)
      const target = files.find((f) => f.tabs.includes(tab) && f.index === targetIdx)
      if (!dragged || !target || dragged === target) return
      // Move within the tab's layout so group markers keep their own slots —
      // renumbering sounds alone lets them collide with the markers.
      const layout = captureBoardLayout(this.configFile, tab)
      const sections = [layout.orphans, ...layout.groups.map((g) => g.paths)]
      const to = sections.find((sec) => sec.includes(target.path))
      const from = sections.find((sec) => sec.includes(dragged.path))
      if (!to || !from) return
      const at = to.indexOf(target.path)
      from.splice(from.indexOf(dragged.path), 1)
      to.splice(at, 0, dragged.path)
      this.pushBeforeChange()
      applyBoardLayout(this.configFile, tab, layout)
      this.writeConfig()
    },

    // ── Tabs ──────────────────────────────────────────────────────────────────
    addTab(name: string) {
      const trimmed = String(name ?? '').trim()
      if (!trimmed) return
      if (this.configFile.tabList.some((t) => t.name === trimmed)) return
      this.pushBeforeChange()
      this.configFile.tabList.push({ name: trimmed })
      this.writeConfig()
    },

    removeTab(name: string) {
      this.pushBeforeChange()
      removeTabFrom(this.configFile, name)
      this.writeConfig()
    },

    renameTab(oldName: string, newName: string) {
      const trimmed = String(newName ?? '').trim()
      if (!trimmed || trimmed === oldName) return
      if (!this.configFile.tabList.some((t) => t.name === oldName)) return
      if (this.configFile.tabList.some((t) => t.name === trimmed)) return
      this.pushBeforeChange()
      renameTabIn(this.configFile, oldName, trimmed)
      this.writeConfig()
    },

    setTabColor(name: string, color: string) {
      const tab = this.configFile.tabList.find((t) => t.name === name)
      if (!tab) return
      this.pushColorHistory()
      tab.color = color
      this.schedulePersist()
    },

    reorderTabs(draggedName: string, targetName: string) {
      const list = this.configFile.tabList
      const from = list.findIndex((t) => t.name === draggedName)
      const to = list.findIndex((t) => t.name === targetName)
      if (from === -1 || to === -1 || from === to) return
      this.pushBeforeChange()
      const [item] = list.splice(from, 1)
      if (!item) return
      list.splice(to, 0, item)
      this.writeConfig()
    },

    // ── Separators / Groups ───────────────────────────────────────────────────
    addSeparator(tab: string, position: number, name?: string) {
      this.pushBeforeChange()
      if (!this.configFile.separators) this.configFile.separators = []
      const id = newSeparatorId()
      this.configFile.separators.push({
        id,
        tab,
        position,
        ...(name ? { name } : {}),
      })
      // Callers pass a slot between two sounds (e.g. 2.5). Renumber the tab so
      // the marker owns a whole number like everything else.
      applyBoardLayout(this.configFile, tab, captureBoardLayout(this.configFile, tab))
      this.writeConfig()
    },

    removeSeparator(id: string) {
      const sep = (this.configFile.separators ?? []).find((s) => s.id === id)
      if (!sep) return
      this.pushBeforeChange()
      changingGroups(this.configFile, sep.tab, () => {
        this.configFile.separators = this.configFile.separators.filter((s) => s.id !== id)
      })
      this.writeConfig()
    },

    setSeparatorPosition(id: string, position: number) {
      const sep = (this.configFile.separators ?? []).find((s) => s.id === id)
      if (sep) {
        this.pushBeforeChange()
        sep.position = position
        this.writeConfig()
      }
    },

    updateSeparator(id: string, patch: Partial<Omit<Separator, 'id'>>) {
      const sep = (this.configFile.separators ?? []).find((s) => s.id === id)
      if (!sep) return
      this.pushBeforeChange()
      if ('name' in patch) {
        const n = patch.name?.trim()
        if (n) sep.name = n
        else delete sep.name
      }
      if ('borderColor' in patch) {
        if (patch.borderColor) sep.borderColor = patch.borderColor
        else delete sep.borderColor
      }
      if ('nameColor' in patch) {
        if (patch.nameColor) sep.nameColor = patch.nameColor
        else delete sep.nameColor
      }
      if ('bgColor' in patch) {
        if (patch.bgColor) sep.bgColor = patch.bgColor
        else delete sep.bgColor
      }
      if ('buttonAlign' in patch) {
        if (patch.buttonAlign) sep.buttonAlign = patch.buttonAlign
        else delete sep.buttonAlign
      }
      if ('width' in patch) {
        const width = normalizeGroupWidth(patch.width)
        if (width) sep.width = width
        else delete sep.width
      }
      if ('height' in patch) {
        const height = normalizeGroupHeight(patch.height)
        if (height) sep.height = height
        else delete sep.height
      }
      if ('position' in patch && typeof patch.position === 'number') {
        sep.position = patch.position
      }
      if ('tab' in patch && patch.tab) sep.tab = patch.tab
      this.writeConfig()
    },

    /**
     * Fold groups up or open them again. Kept with the project, but not an
     * undo step: it changes what is on screen, not the board.
     */
    setGroupsCollapsed(ids: string[], collapsed: boolean) {
      let changed = false
      for (const sep of this.configFile.separators ?? []) {
        if (!ids.includes(sep.id) || !!sep.collapsed === collapsed) continue
        if (collapsed) sep.collapsed = true
        else delete sep.collapsed
        changed = true
      }
      if (changed) this.writeConfig()
    },

    setTabButtonAlign(tabName: string, align: ButtonAlign | undefined) {
      const tab = this.configFile.tabList.find((t) => t.name === tabName)
      if (!tab) return
      this.pushBeforeChange()
      if (align) tab.buttonAlign = align
      else delete tab.buttonAlign
      this.writeConfig()
    },

    /** Tab order key for a sound (global index on "All"). */
    soundOrderOnTab(sound: SoundFile, tab: string): number {
      return soundOrderOnTab(sound, tab)
    },

    setSoundOrderOnTab(sound: SoundFile, tab: string, order: number) {
      setSoundOrderOnTab(sound, tab, order)
    },

    /**
     * Rewrite dense interleaved order for a tab: orphan sounds, then each
     * group marker + its members. Keeps relative membership from `layout`.
     */
    applyBoardLayoutSilent(tab: string, layout: BoardLayout) {
      applyBoardLayout(this.configFile, tab, layout)
    },

    /**
     * Apply a layout read from the screen. With a search or tag filter active
     * the screen shows only part of the tab; the hidden sounds keep their
     * place instead of colliding with the renumbered visible ones.
     */
    applyBoardLayout(tab: string, layout: BoardLayout) {
      const merged = mergeHiddenIntoLayout(captureBoardLayout(this.configFile, tab), layout)
      this.pushBeforeChange()
      applyBoardLayout(this.configFile, tab, merged)
      this.writeConfig()
    },

    /**
     * Put buttons where they were dropped: the layout of the tab, and the
     * spot of each sound in `spots` by path, in rem. One undo step.
     */
    placeSounds(tab: string, layout: BoardLayout, spots: Record<string, Spot>) {
      const merged = mergeHiddenIntoLayout(captureBoardLayout(this.configFile, tab), layout)
      this.pushBeforeChange()
      applyBoardLayout(this.configFile, tab, merged)
      for (const f of this.soundsAt(Object.keys(spots))) {
        if (f.tabs.includes(tab)) setSoundSpotOnTab(f, tab, spots[f.path])
      }
      this.writeConfig()
    },

    /** Line the buttons of a group up again and give it its own height, or of the whole tab without one. */
    resetPlacement(tab: string, groupId?: string | null) {
      const members = groupMembership(this.configFile, tab)
      const files = this.configFile.files
        .filter((f) => f.tabSpots?.[tab] && (!groupId || members.get(f.path) === groupId))
      const groups = (this.configFile.separators ?? [])
        .filter((s) => s.tab === tab && s.height != null && (!groupId || s.id === groupId))
      if (!files.length && !groups.length) return
      this.pushBeforeChange()
      for (const f of files) setSoundSpotOnTab(f, tab, undefined)
      for (const s of groups) delete s.height
      this.writeConfig()
    },

    /** Snapshot orphans + groups with member paths from current positions. */
    captureBoardLayout(tab: string): BoardLayout {
      return captureBoardLayout(this.configFile, tab)
    },

    /**
     * Reorder groups on a tab (orphans stay first). Member sounds move with
     * their group. `orderedSepIds` is the new group order.
     */
    moveGroupWithMembers(tab: string, orderedSepIds: string[]) {
      const layout = this.captureBoardLayout(tab)
      const byId = new Map(layout.groups.map((g) => [g.id, g]))
      const groups = orderedSepIds
        .map((id) => byId.get(id))
        .filter((g): g is { id: string; paths: string[] } => !!g)
      // Keep any groups missing from orderedSepIds at the end (safety).
      for (const g of layout.groups) {
        if (!orderedSepIds.includes(g.id)) groups.push(g)
      }
      this.applyBoardLayout(tab, { orphans: layout.orphans, groups })
    },

    /**
     * Put the sounds at `paths` into a group of `tab`: an existing one, a
     * new one made for exactly these sounds (`{ id, create: true }`, the
     * caller picks the id with `newSeparatorId`), or none (`null`). Only
     * the named sounds move; the ones after them stay where they are.
     * Returns false when nothing could be moved.
     */
    moveSoundsToGroup(tab: string, paths: string[], target: GroupTarget, name?: string): boolean {
      if (!moveToGroup(captureBoardLayout(this.configFile, tab), paths, target)) return false
      this.pushBeforeChange()
      this.placeInGroup(tab, paths, target, name)
      this.writeConfig()
      return true
    },

    /** The change `moveSoundsToGroup` makes, without an undo step and without saving. */
    placeInGroup(tab: string, paths: string[], target: GroupTarget, name?: string) {
      const next = moveToGroup(captureBoardLayout(this.configFile, tab), paths, target)
      if (!next) return
      if (target?.create) {
        if (!this.configFile.separators) this.configFile.separators = []
        const label = name?.trim()
        this.configFile.separators.push({ id: target.id, tab, position: 0, ...(label ? { name: label } : {}) })
      }
      applyBoardLayout(this.configFile, tab, next)
    },

    // ── Bulk / misc ───────────────────────────────────────────────────────────
    resetAll() {
      this.pushBeforeChange()
      const extra = this.configFile.extraSettings
      this.configFile = emptyConfig()
      if (extra) this.configFile.extraSettings = extra
      this.normalizeIndexes()
      this.filteredFiles = []
      this.noteIntentionalEmpty()
      this.writeConfig()
    },

    ReturnStatusAll() {
      this.configFile.files.forEach((file) => { file.active = false })
    },

    // ── Tags / filter / sort ─────────────────────────────────────────────────
    /** The filter of a board that came from somewhere else may lack its lists. */
    normalizeFilterSettings() {
      const settings = this.configFile.settings
      if (!settings) return
      const clean = (list: unknown) => (Array.isArray(list) ? list.filter(Boolean) : [])
      settings.selectedTagIds = clean(settings.selectedTagIds)
      settings.selectedFileTypes = clean(settings.selectedFileTypes)
    },

    persistSelectedTagIds(ids: string[]) {
      this.configFile.settings.selectedTagIds = [...ids]
      this.applyBoardFilter()
      this.writeConfig()
    },

    persistSelectedFileTypes(types: string[]) {
      this.configFile.settings.selectedFileTypes = [...types]
      this.applyBoardFilter()
      this.writeConfig()
    },

    setSortMode(mode: SortMode) {
      const next = normalizeSortMode(mode)
      if (normalizeSortMode(this.configFile.settings.sortMode) === next) return
      this.configFile.settings.sortMode = next
      this.writeConfig()
      if (next === 'duration') void this.warmDurations()
    },

    addTag(name: string, color: string): SoundTag {
      this.pushBeforeChange()
      if (!this.configFile.tags) this.configFile.tags = []
      const used = new Set(this.configFile.tags.map((t) => t.id))
      const tag: SoundTag = {
        id: newSoundId(used),
        name: name.trim() || 'Tag',
        color: color || '#00d4ff',
      }
      this.configFile.tags.push(tag)
      this.writeConfig()
      return tag
    },

    updateTag(id: string, patch: Partial<Pick<SoundTag, 'name' | 'color'>>) {
      const tag = (this.configFile.tags ?? []).find((t) => t.id === id)
      if (!tag) return
      this.pushBeforeChange()
      if (patch.name != null) tag.name = patch.name
      if (patch.color != null) tag.color = patch.color
      this.writeConfig()
    },

    removeTag(id: string) {
      this.pushBeforeChange()
      this.configFile.tags = (this.configFile.tags ?? []).filter((t) => t.id !== id)
      for (const f of this.configFile.files) {
        if (!f.tagIds?.length) continue
        f.tagIds = f.tagIds.filter((tid) => tid !== id)
      }
      const selected = this.configFile.settings.selectedTagIds ?? []
      if (selected.includes(id)) {
        this.configFile.settings.selectedTagIds = selected.filter((tid) => tid !== id)
      }
      this.applyBoardFilter()
      this.writeConfig()
    },

    /** Gives the sounds the tag, or takes it from them when all of them have it. */
    toggleSoundTag(paths: string[], tagId: string) {
      const files = this.soundsAt(paths)
      if (!files.length) return
      this.pushBeforeChange()
      const off = files.every((f) => f.tagIds?.includes(tagId))
      for (const f of files) {
        const cur = f.tagIds ?? []
        if (off) f.tagIds = cur.filter((id) => id !== tagId)
        else if (!cur.includes(tagId)) f.tagIds = [...cur, tagId]
      }
      this.applyBoardFilter()
      this.writeConfig()
    },

    /** Works out `filteredFiles` from the search text, the tags and the file types (`utils/boardFilter`). */
    applyBoardFilter(searchTerm?: string) {
      if (searchTerm != null) this._searchTerm = searchTerm
      const settings = this.configFile.settings
      this.filteredFiles = filterBoard(this.configFile.files ?? [], {
        text: this._searchTerm ?? '',
        tagIds: settings?.selectedTagIds ?? [],
        types: settings?.selectedFileTypes ?? [],
      })
    },

    async warmSoundMeta() {
      const session = this._sessionId
      const need = this.configFile.files.filter((f) => f.path && (f.fileSize == null || f.addedAt == null))
      if (!need.length) return
      try {
        const { invoke } = await import('@tauri-apps/api/core')
        const metas = await invoke<{ path: string; size: number; mtime: number }[]>(
          'get_sound_file_meta',
          { paths: need.map((f) => f.path) },
        )
        // Another project was opened meanwhile: these numbers are not its.
        if (this._sessionId !== session) return
        const byPath = new Map(metas.map((m) => [m.path, m]))
        const fallback = Date.now()
        let changed = false
        for (const f of this.configFile.files) {
          const m = byPath.get(f.path)
          if (f.fileSize == null) {
            f.fileSize = m?.size ?? 0
            changed = true
          }
          if (f.addedAt == null) {
            f.addedAt = m?.mtime && m.mtime > 0 ? Number(m.mtime) : fallback
            changed = true
          }
        }
        if (changed) this.writeConfig({ silent: true })
      } catch (e) {
        console.error('Failed to warm sound file meta', e)
      }
    },

    async warmDurations() {
      const session = this._sessionId
      const paths = this.configFile.files
        .filter((f) => f.path && (f.durationSecs == null || f.durationSecs <= 0))
        .map((f) => f.path)
      if (!paths.length) return
      const { invoke } = await import('@tauri-apps/api/core')
      let changed = false
      for (const path of paths) {
        let dur: number | null = null
        try {
          dur = await invoke<number>('get_sound_duration', { soundPath: path })
        } catch { /* missing / undecodable */ }
        // Another project was opened meanwhile: stop measuring the old one.
        if (this._sessionId !== session) return
        if (typeof dur !== 'number' || dur <= 0) continue
        // Looked up again: undo or discard may have replaced the board's objects.
        const file = this.configFile.files.find((f) => f.path === path)
        if (file) {
          file.durationSecs = dur
          changed = true
        }
      }
      if (changed) this.writeConfig({ silent: true })
    },
  },
})
