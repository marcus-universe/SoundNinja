import { defineStore } from 'pinia'
import { tt } from '~/utils/tt'
import { useProjectStore } from './project'
import { isNarrowWindow } from '~/utils/narrowWindow'
import type { ImportReviewState } from '~/utils/importReview'
import type { FolderNeeds } from '~/utils/projectFolder'

interface ContextMenuState {
  visible: boolean
  x: number
  y: number
  type: 'tab' | 'sound' | 'separator' | 'board' | null
  targetName: string
  targetIndex: number
  /** The sounds the menu is for: the one that was clicked, or the whole selection it is in. */
  targetPaths: string[]
}

/** One button of a question dialog. `askChoice` resolves with its `id`. */
export interface ChoiceOption {
  id: string
  label: string
  /** Hint shown under the button label. */
  hint?: string
  /**
   * The answer throws work away. Such a button never has the focus when the
   * dialog opens, so that Enter alone cannot lose anything.
   */
  danger?: boolean
}

/**
 * A question for `askChoice`: title, message and the buttons to answer it
 * with. The texts are shown as given, so pass them translated.
 */
export interface ChoicePrompt {
  title: string
  message: string
  choices: ChoiceOption[]
  /** Returned when the dialog is dismissed (close button / backdrop). */
  cancelId: string
}

/** What the dialog of `askProjectFolder` starts with. */
export interface FolderPrompt {
  /** The project that gets a folder. It is only read. */
  src: string
  /** Where the folder goes, and its name. */
  dir: string
  name: string
  /** What has to fit into it (see `folderNeeds`). */
  needs: FolderNeeds
}

/** The answer: the project file to be, and whether sounds are linked instead of copied. */
export interface FolderChoice {
  target: string
  link: boolean
}

// Promise resolvers live outside the store: functions are not state.
let choiceResolver: ((id: string) => void) | null = null
let folderResolver: ((value: FolderChoice | null) => void) | null = null

/**
 * State of the interface that belongs to no project and is not saved: the
 * current tab, open dialogs and overlays, the search text,
 * multi-selection, drag state, the context menu. It is not mirrored to the
 * web UI either: every window and every browser has its own.
 *
 * The tag and file type filters belong to the project and are read from there;
 * `toggleSelectedTag`, `toggleFileType` and `clearBoardFilters` change them.
 * `askChoice` and `askProjectFolder` put up a dialog and resolve when the user
 * has answered.
 */
export const useAppStore = defineStore('app', {
  state: () => ({
    navbar: ['add', 'project', 'settings', 'about'] as string[],
    /** The filters beside the board. They come and go with the search field. */
    filterPanelOpen: false,
    /** The tag list of the filter panel shows its editor. */
    filterEditTags: false,
    currentTab: 'All',
    /** The sound being moved with the arrow keys or a controller (see SoundContainer). */
    movingSoundPath: null as string | null,
    activeOverlay: null as 'settings' | 'about' | null,
    pendingSettingsTab: null as string | null,
    /** Scroll target inside a settings tab (e.g. 'klipyApi'). */
    pendingSettingsSection: null as string | null,
    /** Prefill Settings → Hotkeys with this sound id (context-menu assign). */
    pendingHotkeySoundId: null as string | null,
    /** The same for Settings → MIDI, which then listens for a message. */
    pendingMidiSoundId: null as string | null,
    /** The dialog that looks for sounds that are on the board twice. */
    duplicatesActive: false,
    PopupActive: { active: false, type: 'addTab' } as { active: boolean; type: string },
    RenameContent: '',
    ErrorMessage: '',
    ErrorActive: false,
    Searchbar: {
      SearchbarActive: false,
      SearchbarContent: '',
    },
    importChooserActive: false,
    importReview: null as ImportReviewState | null,
    dropActive: false,
    selectProjectActive: false,
    relinkActive: false,
    multiSelectActive: false,
    selectedSoundPaths: [] as string[],
    /**
     * Multi-select was started with Shift or Ctrl and a click on a sound. It
     * then ends by itself with the last sound that is deselected.
     */
    multiSelectAuto: false,
    /** Last non-shift click in multi-select; Shift+click ranges from here. */
    selectionAnchorPath: null as string | null,
    draggingSoundIndex: null as number | null,
    draggingTabName: null as string | null,
    /** The sounds the open GIF picker is for, or null. */
    gifPickerPaths: null as string[] | null,
    /** Question dialog awaiting an answer (see `askChoice`). */
    choicePrompt: null as ChoicePrompt | null,
    /** Counts the questions asked, so that a new one is a new dialog and not the old one with other buttons. */
    choicePromptId: 0,
    /** The dialog that asks where the folder of a project goes (see `askProjectFolder`). */
    folderPrompt: null as FolderPrompt | null,
    contextMenu: {
      visible: false,
      x: 0,
      y: 0,
      type: null,
      targetName: '',
      targetIndex: -1,
      targetPaths: [],
    } as ContextMenuState,
  }),

  getters: {
    selectedTagIds: (): string[] => useProjectStore().configFile.settings?.selectedTagIds ?? [],
    selectedFileTypes: (): string[] => useProjectStore().configFile.settings?.selectedFileTypes ?? [],
    /** The board shows only a part of the sounds. */
    boardFiltered(state): boolean {
      return !!state.Searchbar.SearchbarContent.trim() || this.selectedTagIds.length > 0 || this.selectedFileTypes.length > 0
    },
  },

  actions: {
    setPopupActive({ active, type }: { active: boolean; type: string }) {
      this.PopupActive.active = active
      this.PopupActive.type = type
    },

    setRenameContent({ name }: { name: string }) {
      const projectStore = useProjectStore()
      // Groups may clear the name (empty → untitled placeholder).
      if (name === '' && this.PopupActive.type !== 'renameGroup') {
        this.ErrorMessage = tt('rename.emptyField')
        return
      }
      this.RenameContent = name
      this.ErrorMessage = ''
      if (this.PopupActive.type === 'addTab') {
        projectStore.addTab(name)
      } else if (this.PopupActive.type === 'renameTab') {
        projectStore.renameTab(this.contextMenu.targetName, name)
        if (this.currentTab === this.contextMenu.targetName) {
          this.currentTab = name
        }
      } else if (this.PopupActive.type === 'renameSound') {
        projectStore.renameSound(this.contextMenu.targetIndex, name)
      } else if (this.PopupActive.type === 'renameGroup') {
        projectStore.updateSeparator(this.contextMenu.targetName, { name })
        return
      }
      projectStore.writeConfig()
    },

    setErrorActive(val: string | boolean) {
      if (val === false || val === '') {
        this.ErrorActive = false
        this.ErrorMessage = ''
      } else {
        this.ErrorActive = true
        this.ErrorMessage = String(val)
      }
    },

    /**
     * Opens or closes the search. The filters come with it, except in a
     * narrow window: there they lie over the board, and are opened with the
     * button in the search field.
     */
    setSearchOpen(val: boolean) {
      this.Searchbar.SearchbarActive = val
      this.filterPanelOpen = val && !isNarrowWindow()
      if (!val) this.filterEditTags = false
    },

    setFilterPanelOpen(val: boolean) {
      this.filterPanelOpen = val
    },

    /** Opens the search with its filters, ready to add and change tags. */
    openTagEditor() {
      this.setSearchOpen(true)
      this.filterPanelOpen = true
      this.filterEditTags = true
    },

    toggleSelectedTag(id: string) {
      const on = this.selectedTagIds
      useProjectStore().persistSelectedTagIds(on.includes(id) ? on.filter((x) => x !== id) : [...on, id])
    },

    toggleFileType(type: string) {
      const on = this.selectedFileTypes
      useProjectStore().persistSelectedFileTypes(on.includes(type) ? on.filter((x) => x !== type) : [...on, type])
    },

    setSearchText(text: string) {
      this.Searchbar.SearchbarContent = text
      useProjectStore().applyBoardFilter(text)
    },

    /** Everything back to the whole board: text, tags, file types and the order. */
    clearBoardFilters() {
      const projectStore = useProjectStore()
      projectStore.persistSelectedTagIds([])
      projectStore.persistSelectedFileTypes([])
      projectStore.setSortMode('user')
      this.setSearchText('')
    },

    setSelectProjectActive(val: boolean) {
      this.selectProjectActive = val
    },

    setRelinkActive(val: boolean) {
      this.relinkActive = val
    },

    setCurrentTab(val: string) {
      this.currentTab = val
      this.selectionAnchorPath = null
    },

    /** Goes to the next (1) or previous (-1) tab, round at the ends. */
    stepTab(step: 1 | -1) {
      const names = ['All', ...(useProjectStore().configFile?.tabList ?? []).map((t) => t.name)]
      const next = names[(names.indexOf(this.currentTab) + step + names.length) % names.length]
      if (next && next !== this.currentTab) this.setCurrentTab(next)
    },

    setActiveOverlay(val: 'settings' | 'about' | null) {
      this.activeOverlay = val
    },

    openSettingsTab(tab: string, section?: string) {
      this.activeOverlay = 'settings'
      this.pendingSettingsTab = tab
      this.pendingSettingsSection = section ?? null
    },

    consumePendingSettingsTab(): string | null {
      const t = this.pendingSettingsTab
      this.pendingSettingsTab = null
      return t
    },

    consumePendingSettingsSection(): string | null {
      const s = this.pendingSettingsSection
      this.pendingSettingsSection = null
      return s
    },

    consumePendingHotkeySoundId(): string | null {
      const id = this.pendingHotkeySoundId
      this.pendingHotkeySoundId = null
      return id
    },

    setImportReview(state: ImportReviewState | null) {
      this.importReview = state
    },

    clearImportReview() {
      this.importReview = null
    },

    setDropActive(val: boolean) {
      this.dropActive = !!val
    },

    setImportChooserActive(val: boolean) {
      this.importChooserActive = val
    },

    setMultiSelectActive(val: boolean) {
      this.multiSelectActive = val
      this.multiSelectAuto = false
      if (!val) {
        this.selectedSoundPaths = []
        this.selectionAnchorPath = null
      }
    },

    /** Starts moving a sound with the arrow keys or the D-pad. */
    startSoundMove(path: string) {
      this.movingSoundPath = path
    },

    endSoundMove() {
      this.movingSoundPath = null
    },

    toggleMultiSelectActive() {
      this.setMultiSelectActive(!this.multiSelectActive)
    },

    /** Shift or Ctrl and a click on a sound, with multi-select off: switches it on, with this sound selected. */
    startSoundSelection(path: string) {
      this.setMultiSelectActive(true)
      this.multiSelectAuto = true
      this.toggleSoundSelection(path)
    },

    endEmptySelection() {
      if (this.multiSelectAuto && !this.selectedSoundPaths.length) this.setMultiSelectActive(false)
    },

    /**
     * The sounds of the project changed: `moved` holds the ones that got
     * another path (a folder project moves files with their tab), old → new,
     * and `exists` tells whether a path is still there. Sounds that are gone
     * leave the selection.
     */
    followSoundPaths(moved: ReadonlyMap<string, string>, exists: (path: string) => boolean) {
      const to = (path: string) => moved.get(path) ?? path
      if (this.contextMenu.targetPaths.length) this.contextMenu.targetPaths = this.contextMenu.targetPaths.map(to)
      if (this.gifPickerPaths) this.gifPickerPaths = this.gifPickerPaths.map(to)
      if (!this.selectedSoundPaths.length) return
      this.selectedSoundPaths = this.selectedSoundPaths.map(to).filter(exists)
      const anchor = this.selectionAnchorPath && to(this.selectionAnchorPath)
      this.selectionAnchorPath = anchor && exists(anchor) ? anchor : null
      this.endEmptySelection()
    },

    toggleSoundSelection(path: string) {
      const i = this.selectedSoundPaths.indexOf(path)
      if (i === -1) this.selectedSoundPaths.push(path)
      else this.selectedSoundPaths.splice(i, 1)
      this.selectionAnchorPath = path
      this.endEmptySelection()
    },

    selectSoundRange(paths: string[]) {
      if (!paths.length) return
      const set = new Set(this.selectedSoundPaths)
      for (const p of paths) set.add(p)
      this.selectedSoundPaths = [...set]
    },

    clearSoundSelection() {
      this.selectedSoundPaths = []
      this.selectionAnchorPath = null
      this.endEmptySelection()
    },

    openContextMenu({
      x, y, type, targetName, targetIndex, targetPaths = [],
    }: { x: number; y: number; type: 'tab' | 'sound' | 'separator' | 'board'; targetName: string; targetIndex: number; targetPaths?: string[] }) {
      this.contextMenu = { visible: true, x, y, type, targetName, targetIndex, targetPaths }
    },

    closeContextMenu() {
      this.contextMenu.visible = false
    },

    openGifPicker(paths: string[]) {
      this.gifPickerPaths = paths
    },

    closeGifPicker() {
      this.gifPickerPaths = null
    },

    /** Show a question dialog. Resolves with the id of the chosen option. */
    askChoice(prompt: ChoicePrompt): Promise<string> {
      // A second question replaces the first, which then counts as cancelled.
      if (choiceResolver && this.choicePrompt) choiceResolver(this.choicePrompt.cancelId)
      this.choicePrompt = prompt
      this.choicePromptId += 1
      return new Promise((resolve) => { choiceResolver = resolve })
    },

    resolveChoice(id?: string) {
      const prompt = this.choicePrompt
      const resolve = choiceResolver
      this.choicePrompt = null
      choiceResolver = null
      if (resolve) resolve(id ?? prompt?.cancelId ?? 'cancel')
    },

    /** Asks where the folder of a project goes and how its sounds get there. Null = cancelled. */
    askProjectFolder(prompt: FolderPrompt): Promise<FolderChoice | null> {
      if (folderResolver) folderResolver(null)
      this.folderPrompt = prompt
      return new Promise((resolve) => { folderResolver = resolve })
    },

    resolveProjectFolder(value: FolderChoice | null) {
      const resolve = folderResolver
      this.folderPrompt = null
      folderResolver = null
      if (resolve) resolve(value)
    },
  },
})
