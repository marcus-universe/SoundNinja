import { defineStore } from 'pinia'
import { tt } from '~/utils/tt'
import { useProjectStore } from './project'
import type { ImportReviewState } from '~/utils/importReview'

interface ContextMenuState {
  visible: boolean
  x: number
  y: number
  type: 'tab' | 'sound' | 'separator' | 'board' | null
  targetName: string
  targetIndex: number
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

/**
 * What goes into the project file, as the user picks it in the dialog of
 * `askSaveOptions`. The two fields mean the same as in `ProjectMeta`.
 */
export interface SaveOptions {
  embedAudio: boolean
  embedGifs: boolean
}

// Promise resolvers live outside the store: functions are not state.
let choiceResolver: ((id: string) => void) | null = null
let saveOptionsResolver: ((value: SaveOptions | null) => void) | null = null

/**
 * State of the interface that belongs to no project and is not saved: the
 * current tab, open dialogs and overlays, search text and tag filter,
 * multi-selection, drag state, the context menu. It is not mirrored to the
 * web UI either: every window and every browser has its own.
 *
 * The one thing that reaches a project file is the tag filter, which
 * `toggleSelectedTag` and `clearBoardFilters` also store in the project.
 * `askChoice` and `askSaveOptions` put up a dialog and resolve when the user
 * has answered.
 */
export const useAppStore = defineStore('app', {
  state: () => ({
    navbar: ['add', 'project', 'filter', 'settings', 'about'] as string[],
    filterPanelOpen: false,
    selectedTagIds: [] as string[],
    currentTab: 'All',
    /** The sound being moved with the arrow keys or a controller (see SoundContainer). */
    movingSoundPath: null as string | null,
    activeOverlay: null as 'settings' | 'about' | null,
    pendingSettingsTab: null as string | null,
    /** Scroll target inside a settings tab (e.g. 'klipyApi'). */
    pendingSettingsSection: null as string | null,
    /** Prefill Settings → Hotkeys with this sound id (context-menu assign). */
    pendingHotkeySoundId: null as string | null,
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
    /** Last non-shift click in multi-select; Shift+click ranges from here. */
    selectionAnchorPath: null as string | null,
    draggingSoundIndex: null as number | null,
    draggingTabName: null as string | null,
    /** Sound array index whose GIF picker is open, or null. */
    gifPickerIndex: null as number | null,
    /** Question dialog awaiting an answer (see `askChoice`). */
    choicePrompt: null as ChoicePrompt | null,
    /** Counts the questions asked, so that a new one is a new dialog and not the old one with other buttons. */
    choicePromptId: 0,
    /** "What goes into the project file" dialog (see `askSaveOptions`). */
    saveOptionsPrompt: null as (SaveOptions & { firstSave: boolean }) | null,
    contextMenu: {
      visible: false,
      x: 0,
      y: 0,
      type: null,
      targetName: '',
      targetIndex: -1,
    } as ContextMenuState,
  }),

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

    setSearchOpen(val: boolean) {
      this.Searchbar.SearchbarActive = val
    },

    setFilterPanelOpen(val: boolean) {
      this.filterPanelOpen = val
    },

    toggleFilterPanel() {
      this.filterPanelOpen = !this.filterPanelOpen
    },

    /** Load persisted tag filter without writing the project. */
    hydrateSelectedTagIds(ids: string[]) {
      this.selectedTagIds = [...ids]
    },

    toggleSelectedTag(id: string) {
      const i = this.selectedTagIds.indexOf(id)
      if (i === -1) this.selectedTagIds.push(id)
      else this.selectedTagIds.splice(i, 1)
      const projectStore = useProjectStore()
      projectStore.persistSelectedTagIds([...this.selectedTagIds])
    },

    clearBoardFilters() {
      this.Searchbar.SearchbarContent = ''
      this.selectedTagIds = []
      const projectStore = useProjectStore()
      projectStore.persistSelectedTagIds([])
      projectStore.setSortMode('user')
      projectStore.applyBoardFilter('')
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

    toggleSoundSelection(path: string) {
      const i = this.selectedSoundPaths.indexOf(path)
      if (i === -1) this.selectedSoundPaths.push(path)
      else this.selectedSoundPaths.splice(i, 1)
      this.selectionAnchorPath = path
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
    },

    openContextMenu({
      x, y, type, targetName, targetIndex,
    }: { x: number; y: number; type: 'tab' | 'sound' | 'separator' | 'board'; targetName: string; targetIndex: number }) {
      this.contextMenu = { visible: true, x, y, type, targetName, targetIndex }
    },

    closeContextMenu() {
      this.contextMenu.visible = false
    },

    openGifPicker(targetIndex: number) {
      this.gifPickerIndex = targetIndex
    },

    closeGifPicker() {
      this.gifPickerIndex = null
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

    /** Ask what the project file should contain. Null = cancelled. */
    askSaveOptions(initial: SaveOptions, firstSave: boolean): Promise<SaveOptions | null> {
      if (saveOptionsResolver) saveOptionsResolver(null)
      this.saveOptionsPrompt = { ...initial, firstSave }
      return new Promise((resolve) => { saveOptionsResolver = resolve })
    },

    resolveSaveOptions(value: SaveOptions | null) {
      const resolve = saveOptionsResolver
      this.saveOptionsPrompt = null
      saveOptionsResolver = null
      if (resolve) resolve(value)
    },
  },
})
