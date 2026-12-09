/**
 * The state of the open project as the status button shows it: one badge,
 * its wording, and what a click on it does.
 */
import { emit } from '@tauri-apps/api/event'
import { computed } from 'vue'
import { useAppStore } from '~/stores/app'
import { useProjectStore } from '~/stores/project'
import { useProjectActivityStore } from '~/stores/projectActivity'
import { statusBadge, type SaveNotes, type StatusBadge } from '~/utils/projectStatus'

/** Asks the app to put the question about a changed project file again. */
export const RESOLVE_CONFLICT_EVENT = 'sn:project-conflict'

/** How many file names a note lists before it trails off. */
const LISTED = 8

/**
 * For the status button (`ProjectStatus`): the badge to show, its translated
 * label, the text read out by a screen reader, and `act`, the click handler.
 * Call it in a component's setup; it uses `useI18n`.
 *
 * `act` saves by emitting the Tauri event `menu_save`, raises
 * `RESOLVE_CONFLICT_EVENT` on `window` for a conflict, and for a warning
 * shows the notes of the last save and marks them as read.
 */
export function useProjectStatus() {
  const { t } = useI18n()
  const projectStore = useProjectStore()
  const activity = useProjectActivityStore()
  const app = useAppStore()

  const badge = computed<StatusBadge>(() => statusBadge({
    saving: activity.savingVisible,
    conflict: projectStore.saveConflict,
    error: !!projectStore.saveError,
    warning: !!activity.notes,
    // A change made right after the save: not saved any more, whether or
    // not it is shown as unsaved yet.
    justSaved: activity.justSaved && !projectStore.dirty,
    dirty: activity.unsavedShown,
  }))

  const label = computed(() => {
    switch (badge.value) {
      case 'saving': {
        const percent = activity.savePercent
        return percent == null ? t('projectStatus.saving') : t('projectStatus.savingPercent', { count: percent })
      }
      case 'conflict': return t('projectStatus.conflict')
      case 'error': return t('projectStatus.error')
      case 'warning': return t('projectStatus.warning')
      case 'saved': return t('projectStatus.saved')
      case 'unsaved': return t('projectStatus.unsaved')
      default: return t('projectStatus.upToDate')
    }
  })

  /**
   * What a screen reader is told when the state changes. Only outcomes:
   * "saving" and "unsaved" come and go with every edit and would be noise.
   */
  const announcement = computed(() => {
    // A note that every save repeats is read out once, not after each one.
    if (badge.value === 'warning') return activity.notesFresh ? label.value : ''
    return ['saved', 'error', 'conflict'].includes(badge.value) ? label.value : ''
  })

  function notesText(notes: SaveNotes): string {
    const parts: string[] = []
    if (notes.backupError != null) {
      parts.push(notes.backupError
        ? `${t('projectStatus.backupFailed')}\n\n${notes.backupError}`
        : t('projectStatus.backupFailed'))
    }
    if (notes.oversized.length) {
      const shown = notes.oversized.slice(0, LISTED).join('\n')
      const more = notes.oversized.length > LISTED ? '\n…' : ''
      parts.push(`${t('projectStatus.oversized', { count: notes.oversized.length })}\n\n${shown}${more}`)
    }
    return parts.join('\n\n')
  }

  /** The click on the button: whatever the state shown asks for. */
  function act() {
    switch (badge.value) {
      case 'saving':
        return
      case 'conflict':
        window.dispatchEvent(new CustomEvent(RESOLVE_CONFLICT_EVENT))
        return
      case 'warning':
        if (activity.notes) app.setErrorActive(notesText(activity.notes))
        activity.clearNotes()
        return
      default:
        // The same path as File > Save, so the first save of a project asks
        // what the file should contain.
        void emit('menu_save')
    }
  }

  return { badge, label, announcement, act, notesText }
}
