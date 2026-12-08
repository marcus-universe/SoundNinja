/**
 * The way a project gets opened from the UI: what happens to unsaved changes
 * of the project still open, and what the user is told when an open is
 * called off after a backup was already put in place.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** Saves the user asked for, with what they said about waiting. */
const shown = vi.hoisted(() => ({
  manualSave: vi.fn(<T>(work: () => Promise<T>, _opts?: { blocking?: boolean }) => work()),
}))

const fake = vi.hoisted(() => {
  const json = {
    dirty: false,
    autosave: true,
    currentProjectPath: 'C:/board/project.sninja' as string | null,
    configFile: { files: [] as unknown[] },
    lastOpenReport: { recovered: null as string | null },
    missingPaths: [] as string[],
    persistNow: vi.fn(async (_opts?: unknown) => { json.dirty = false }),
    discardChanges: vi.fn(async () => { json.dirty = false }),
    openProject: vi.fn(async (_path: string, _opts?: unknown) => {}),
    saveAs: vi.fn(async (_path: string) => { json.dirty = false }),
    validateSoundPaths: vi.fn(async () => {}),
  }
  const app = {
    askChoice: vi.fn(async (_prompt: { title: string; message: string; cancelId: string }) => 'cancel'),
    setErrorActive: vi.fn(),
    setRelinkActive: vi.fn(),
  }
  const settings = { touchRecent: vi.fn(async () => {}) }
  return { json, app, settings }
})

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async () => false),
  convertFileSrc: (p: string) => p,
}))

// The key, followed by what was filled in: `project.x {"path":"…"}`.
vi.mock('~/utils/tt', () => ({
  tt: (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${JSON.stringify(params)}` : key,
}))
vi.mock('~/stores/app', () => ({ useAppStore: () => fake.app }))
vi.mock('~/stores/appSettings', () => ({ useAppSettingsStore: () => fake.settings }))
// Showing a save is not what these tests are about: it just runs.
vi.mock('~/stores/projectActivity', () => ({ useProjectActivityStore: () => ({ manualSave: shown.manualSave }) }))
vi.mock('~/stores/jsonHandeling', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/stores/jsonHandeling')>()),
  useJsonHandelingStore: () => fake.json,
}))

vi.mock('~/utils/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/utils/db')>()),
  inspectProject: vi.fn(),
  restoreProjectBackup: vi.fn(),
  copyProject: vi.fn(async () => {}),
}))

import {
  inspectProject, restoreProjectBackup, PROJECT_FORMAT_VERSION, type ProjectInspect,
} from '~/utils/db'
import { EDITED_DURING_OPEN } from '~/stores/jsonHandeling'
import { openProjectFlow, resolveSaveConflict } from '~/utils/projectOpen'

const OTHER = 'C:/other/project.sninja'

function inspected(extra: Partial<ProjectInspect> = {}): ProjectInspect {
  return {
    status: 'ok',
    journalRecovered: false,
    stamp: null,
    exists: true,
    sizeBytes: 4096,
    ok: true,
    error: null,
    isNew: false,
    formatVersion: PROJECT_FORMAT_VERSION,
    appVersion: '9.9.9',
    soundCount: 3,
    hasBackup: true,
    ...extra,
  }
}

/** The open is called off once because the board was edited while it loaded. */
function editedDuringFirstLoad() {
  fake.json.openProject.mockImplementationOnce(async () => {
    fake.json.dirty = true
    throw new Error(EDITED_DURING_OPEN)
  })
}

/** Key of a translated text, without what was filled in. */
const keyOf = (text: string) => text.split(' ')[0]!

/** The questions and notices shown so far, by key. */
const messages = () => fake.app.askChoice.mock.calls.map(([prompt]) => keyOf(prompt.message))

beforeEach(() => {
  vi.clearAllMocks()
  fake.json.dirty = false
  fake.json.autosave = true
  fake.json.currentProjectPath = 'C:/board/project.sninja'
  fake.json.lastOpenReport = { recovered: null }
  fake.json.missingPaths = []
  fake.json.openProject.mockImplementation(async () => {})
  fake.app.askChoice.mockImplementation(async () => 'cancel')
  vi.mocked(inspectProject).mockResolvedValue(inspected())
})

describe('opening a project while the open one is edited', () => {
  it('saves the edit and opens the project at the second attempt', async () => {
    editedDuringFirstLoad()
    expect(await openProjectFlow(OTHER)).toBe(true)
    expect(fake.json.persistNow).toHaveBeenCalledTimes(1)
    // The open comes after this save, so the user waits for it.
    expect(shown.manualSave.mock.calls[0]?.[1]).toEqual({ blocking: true })
    expect(fake.json.openProject).toHaveBeenCalledTimes(2)
    // The edit was saved before the attempt that replaced the board.
    expect(fake.json.persistNow.mock.invocationCallOrder[0])
      .toBeLessThan(fake.json.openProject.mock.invocationCallOrder[1]!)
    expect(fake.settings.touchRecent).toHaveBeenCalledTimes(1)
  })

  it('saves the edit also when the caller settled unsaved changes itself', async () => {
    editedDuringFirstLoad()
    expect(await openProjectFlow(OTHER, { settleUnsaved: false })).toBe(true)
    expect(fake.json.persistNow).toHaveBeenCalledTimes(1)
    expect(fake.json.openProject).toHaveBeenCalledTimes(2)
  })

  it('asks about the edit when autosave is off, and stays on the project on Cancel', async () => {
    fake.json.autosave = false
    editedDuringFirstLoad()
    expect(await openProjectFlow(OTHER)).toBe(false)
    expect(fake.app.askChoice).toHaveBeenCalledTimes(1)
    expect(messages()).toEqual(['dialog.unsavedMessage'])
    expect(fake.json.openProject).toHaveBeenCalledTimes(1)
    expect(fake.json.persistNow).not.toHaveBeenCalled()
    expect(fake.json.discardChanges).not.toHaveBeenCalled()
    expect(fake.settings.touchRecent).not.toHaveBeenCalled()
  })

  it('gives up with a message when the board is edited during every attempt', async () => {
    fake.json.openProject.mockImplementation(async () => {
      fake.json.dirty = true
      throw new Error(EDITED_DURING_OPEN)
    })
    await expect(openProjectFlow(OTHER)).rejects.toThrow('project.editedWhileOpening')
    expect(fake.json.openProject).toHaveBeenCalledTimes(3)
    // Each of those edits was saved, none dropped.
    expect(fake.json.persistNow).toHaveBeenCalledTimes(2)
    expect(fake.json.dirty).toBe(true)
  })

  it('drops unsaved changes without asking when the project is reloaded on request', async () => {
    fake.json.dirty = true
    fake.json.autosave = false
    expect(await openProjectFlow('C:/board/project.sninja', { discardEdits: true })).toBe(true)
    expect(fake.app.askChoice).not.toHaveBeenCalled()
    expect(fake.json.persistNow).not.toHaveBeenCalled()
    expect(fake.json.openProject).toHaveBeenCalledWith(
      'C:/board/project.sninja',
      { create: false, discardEdits: true },
    )
  })

  it('passes other failures on without trying again', async () => {
    fake.json.openProject.mockRejectedValueOnce(new Error('disk on fire'))
    await expect(openProjectFlow(OTHER)).rejects.toThrow('disk on fire')
    expect(fake.json.openProject).toHaveBeenCalledTimes(1)
  })
})

describe('opening a damaged project', () => {
  function damagedThenRestored() {
    vi.mocked(inspectProject)
      .mockResolvedValueOnce(inspected({ status: 'damaged', ok: false }))
      .mockResolvedValueOnce(inspected({ soundCount: 7 }))
    vi.mocked(restoreProjectBackup).mockResolvedValue({ damagedPath: `${OTHER}.damaged-1`, stamp: null })
    fake.app.askChoice.mockImplementation(async (prompt) =>
      keyOf(prompt.message) === 'project.damagedMessage' ? 'restore' : 'ok')
  }

  it('never touches the file without asking', async () => {
    vi.mocked(inspectProject).mockResolvedValueOnce(inspected({ status: 'damaged', ok: false }))
    expect(await openProjectFlow(OTHER)).toBe(false)
    expect(restoreProjectBackup).not.toHaveBeenCalled()
    expect(fake.json.openProject).not.toHaveBeenCalled()
  })

  it('leaves a locked or unreadable file alone and says why', async () => {
    vi.mocked(inspectProject).mockResolvedValueOnce(inspected({ status: 'locked', ok: false }))
    await expect(openProjectFlow(OTHER)).rejects.toThrow('project.lockedMessage')
    vi.mocked(inspectProject).mockResolvedValueOnce(inspected({ status: 'unreadable', ok: false }))
    await expect(openProjectFlow(OTHER)).rejects.toThrow('project.unreadableMessage')
    expect(restoreProjectBackup).not.toHaveBeenCalled()
    expect(fake.app.askChoice).not.toHaveBeenCalled()
  })

  it('says once that the backup was restored when the project opens', async () => {
    damagedThenRestored()
    expect(await openProjectFlow(OTHER)).toBe(true)
    expect(restoreProjectBackup).toHaveBeenCalledWith(OTHER)
    expect(messages()).toEqual(['project.damagedMessage', 'project.restoredBackup'])
    // The notice names the place the damaged file was moved to.
    expect(fake.app.askChoice.mock.calls.at(-1)?.[0].message).toContain(`${OTHER}.damaged-1`)
  })

  it('says that the backup was restored also when the project then fails to open', async () => {
    damagedThenRestored()
    fake.json.openProject.mockRejectedValueOnce(new Error('disk on fire'))
    await expect(openProjectFlow(OTHER)).rejects.toThrow('disk on fire')
    // The file on disk is the backup by now, whatever became of the open.
    expect(messages()).toEqual(['project.damagedMessage', 'project.restoredBackup'])
  })

  it('says that the backup was restored when the user declines to convert it', async () => {
    vi.mocked(inspectProject)
      .mockResolvedValueOnce(inspected({ status: 'damaged', ok: false }))
      // The backup was written by an older build.
      .mockResolvedValueOnce(inspected({ formatVersion: 1 }))
    vi.mocked(restoreProjectBackup).mockResolvedValue({ damagedPath: `${OTHER}.damaged-1`, stamp: null })
    fake.app.askChoice.mockImplementation(async (prompt) => {
      if (keyOf(prompt.message) === 'project.damagedMessage') return 'restore'
      if (keyOf(prompt.message) === 'project.upgradeMessage') return 'cancel'
      return 'ok'
    })
    expect(await openProjectFlow(OTHER)).toBe(false)
    expect(fake.json.openProject).not.toHaveBeenCalled()
    expect(messages()).toEqual([
      'project.damagedMessage', 'project.upgradeMessage', 'project.restoredBackup',
    ])
  })

  it('says where the damaged file went when the restored file cannot even be looked at', async () => {
    vi.mocked(inspectProject)
      .mockResolvedValueOnce(inspected({ status: 'damaged', ok: false }))
      .mockRejectedValueOnce(new Error('io error'))
    vi.mocked(restoreProjectBackup).mockResolvedValue({ damagedPath: `${OTHER}.damaged-1`, stamp: null })
    fake.app.askChoice.mockImplementation(async () => 'restore')
    const failure = await openProjectFlow(OTHER).catch((e: unknown) => e as Error)
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toContain('project.restoredUnusable')
    expect((failure as Error).message).toContain(`${OTHER}.damaged-1`)
    expect(fake.json.openProject).not.toHaveBeenCalled()
  })

  describe('that is the one open in this window', () => {
    const OPEN = 'C:/board/project.sninja'
    // Same file, written the way Windows may hand it over.
    const AS_ASKED = 'c:\\board\\Project.sninja'

    /** Restores the backup and answers the question that follows with `choice`. */
    function restoredThen(choice: string) {
      vi.mocked(inspectProject)
        .mockResolvedValueOnce(inspected({ status: 'damaged', ok: false }))
        .mockResolvedValueOnce(inspected())
      vi.mocked(restoreProjectBackup).mockResolvedValue({ damagedPath: `${OPEN}.damaged-1`, stamp: null })
      fake.app.askChoice.mockImplementation(async (prompt) => {
        if (keyOf(prompt.message) === 'project.damagedMessage') return 'restore'
        if (keyOf(prompt.message) === 'project.restoredOpenMessage') return choice
        return 'ok'
      })
    }

    /**
     * What the window holds is the project as it was before the file was
     * damaged, usually newer than the backup. It is never dropped unasked.
     */
    it('asks which version goes on, and writes the one in the window into the file', async () => {
      restoredThen('keep')
      expect(await openProjectFlow(AS_ASKED)).toBe(true)
      expect(messages()).toEqual(['project.damagedMessage', 'project.restoredOpenMessage'])
      expect(fake.app.askChoice.mock.calls.at(-1)?.[0].message).toContain(`${OPEN}.damaged-1`)
      // Over the backup that was just put in place, hence forced.
      expect(fake.json.persistNow).toHaveBeenCalledTimes(1)
      expect(fake.json.persistNow).toHaveBeenCalledWith({ force: true })
      expect(fake.json.openProject).not.toHaveBeenCalled()
    })

    it('keeps the version in the window when the question is dismissed', async () => {
      restoredThen('unused')
      fake.app.askChoice.mockImplementation(async (prompt) =>
        keyOf(prompt.message) === 'project.damagedMessage' ? 'restore' : prompt.cancelId)
      expect(await openProjectFlow(AS_ASKED)).toBe(true)
      expect(fake.json.persistNow).toHaveBeenCalledWith({ force: true })
      expect(fake.json.openProject).not.toHaveBeenCalled()
    })

    it('loads the backup over the window only when that was chosen', async () => {
      restoredThen('backup')
      fake.json.dirty = true
      fake.json.autosave = false
      // Settled once before anything was touched: the user saves.
      fake.app.askChoice.mockImplementationOnce(async () => 'save')
      fake.json.persistNow.mockImplementationOnce(async () => { /* stays dirty: edited again */ })
      expect(await openProjectFlow(AS_ASKED)).toBe(true)
      // No second save and no second question about unsaved changes: the
      // choice was to drop what the window holds.
      expect(fake.json.persistNow).toHaveBeenCalledTimes(1)
      expect(fake.json.openProject).toHaveBeenCalledWith(AS_ASKED, { create: false, discardEdits: true })
      // Told once where the damaged file went, not a second time afterwards.
      expect(messages()).toEqual([
        'dialog.unsavedMessage', 'project.damagedMessage', 'project.restoredOpenMessage',
      ])
    })

    it('says so when the version in the window cannot be written', async () => {
      restoredThen('keep')
      fake.json.persistNow.mockRejectedValueOnce(new Error('disk full'))
      await expect(openProjectFlow(AS_ASKED)).rejects.toThrow('disk full')
      expect(fake.json.openProject).not.toHaveBeenCalled()
    })
  })

  it('asks nothing of the kind when another project than the open one was restored', async () => {
    damagedThenRestored()
    expect(await openProjectFlow(OTHER)).toBe(true)
    expect(messages()).not.toContain('project.restoredOpenMessage')
    expect(fake.json.openProject).toHaveBeenCalledWith(OTHER, { create: false, discardEdits: false })
  })

  it('says that the backup was restored when the user then keeps the open project', async () => {
    damagedThenRestored()
    fake.json.autosave = false
    fake.json.dirty = true
    fake.app.askChoice.mockImplementation(async (prompt) => {
      if (keyOf(prompt.message) === 'project.damagedMessage') return 'restore'
      // First question about unsaved changes: go on. Second: cancel.
      if (keyOf(prompt.message) === 'dialog.unsavedMessage') {
        return messages().filter((m) => m === 'dialog.unsavedMessage').length === 1 ? 'save' : 'cancel'
      }
      return 'ok'
    })
    fake.json.persistNow.mockImplementationOnce(async () => { /* stays dirty: edited again */ })
    expect(await openProjectFlow(OTHER)).toBe(false)
    expect(fake.json.openProject).not.toHaveBeenCalled()
    expect(messages().at(-1)).toBe('project.restoredBackup')
  })
})

describe('a save refused because the file changed elsewhere', () => {
  const OPEN = 'C:/board/project.sninja'
  const answer = (choice: string) =>
    fake.app.askChoice.mockImplementation(async (prompt) =>
      keyOf(prompt.message) === 'project.conflictMessage' ? choice : 'cancel')

  beforeEach(() => {
    fake.json.dirty = true
  })

  it('writes over the other version only when told to', async () => {
    answer('overwrite')
    expect(await resolveSaveConflict()).toBe(true)
    expect(fake.json.persistNow).toHaveBeenCalledWith({ force: true })
    expect(fake.json.openProject).not.toHaveBeenCalled()
    // A save the user asked for, shown as one; nothing to wait for.
    expect(shown.manualSave).toHaveBeenCalledTimes(1)
    expect(shown.manualSave.mock.calls[0]?.[1]?.blocking).toBeFalsy()
  })

  it('saves this version as a copy next to the project', async () => {
    answer('copy')
    expect(await resolveSaveConflict()).toBe(true)
    expect(fake.json.saveAs).toHaveBeenCalledTimes(1)
    // A project in its own folder gets a folder of its own.
    expect(fake.json.saveAs.mock.calls[0]?.[0]).toBe('C:/board_copy/project.sninja')
    expect(fake.json.persistNow).not.toHaveBeenCalled()
    // Copying a project can take long: the user waits for it in a dialog.
    expect(shown.manualSave).toHaveBeenCalledTimes(1)
    expect(shown.manualSave.mock.calls[0]?.[1]).toEqual({ blocking: true })
  })

  /**
   * Reloading drops this window's changes; that is the choice. Were they
   * settled like before any other open, the save would be refused again and
   * wait for the very question that is being answered.
   */
  it('reloads the project from disk without trying to save this version first', async () => {
    answer('reload')
    fake.json.autosave = false
    expect(await resolveSaveConflict()).toBe(true)
    expect(fake.json.persistNow).not.toHaveBeenCalled()
    expect(fake.json.discardChanges).not.toHaveBeenCalled()
    expect(fake.json.openProject).toHaveBeenCalledWith(OPEN, { create: false, discardEdits: true })
    // Only the conflict question was asked, not the one about unsaved changes.
    expect(messages()).toEqual(['project.conflictMessage'])
  })

  it('changes nothing when the decision is put off', async () => {
    answer('cancel')
    expect(await resolveSaveConflict()).toBe(false)
    expect(fake.json.persistNow).not.toHaveBeenCalled()
    expect(fake.json.saveAs).not.toHaveBeenCalled()
    expect(fake.json.openProject).not.toHaveBeenCalled()
    expect(fake.json.dirty).toBe(true)
  })

  it('asks once when several saves are refused during one conflict', async () => {
    answer('cancel')
    const [a, b] = await Promise.all([resolveSaveConflict(), resolveSaveConflict()])
    expect([a, b]).toEqual([false, false])
    expect(fake.app.askChoice).toHaveBeenCalledTimes(1)
  })

  it('reports a failed overwrite and leaves the conflict open', async () => {
    answer('overwrite')
    fake.json.persistNow.mockRejectedValueOnce(new Error('disk full'))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await resolveSaveConflict()).toBe(false)
    quiet.mockRestore()
    expect(fake.app.setErrorActive).toHaveBeenCalledTimes(1)
  })
})
