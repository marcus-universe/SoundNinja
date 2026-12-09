/**
 * Keyboard shortcuts of the main window: the app's own actions (save, undo,
 * search and so on) and the sounds a project binds to keys.
 *
 * Shortcuts are handled on `keydown` while the window has the focus. With
 * "global triggers" on, the sound shortcuts are registered with the system
 * instead (`set_global_sound_hotkeys`) and come back as `global_sound_hotkey`
 * events, also while another program has the focus.
 */
import { invoke } from '@tauri-apps/api/core'
import { watch } from 'vue'
import { useAppSettingsStore } from '~/stores/appSettings'
import { useProjectStore } from '~/stores/project'
import { requestPlay, requestSearch, requestStopAll } from '~/utils/boardCommands'
import { eventToCombo, type AppHotkeyAction } from '~/utils/hotkeys'
import { modalOpen } from '~/utils/overlayHost'
import type { Listen } from '~/utils/tauriEvents'
import type { Teardown } from '~/utils/teardown'

/** The actions that belong to the app shell and not to a store. */
export interface HotkeyActions {
  save(): void
  saveAs(): void
}

/**
 * A menu accelerator and the `keydown` it comes from both reach the app for
 * one key press. Two actions closer together than this count as one.
 */
const DOUBLE_FIRE_MS = 80

/** True when the key press belongs to a text field, where undo means the text. */
function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target instanceof HTMLElement && target.isContentEditable) return true
  return !!target.closest('[contenteditable="true"]')
}

/** What Enter and Space press when it has the focus. */
const PRESSABLE = 'button, a[href], summary, [role="button"], [role="menuitem"], [role="option"], [role="tab"]'

/**
 * True when Enter or Space is meant for the control that has the focus, and
 * not for a shortcut bound to the same key: in a dialog, where the focus is
 * put on a button for exactly that, and wherever the keyboard moved the
 * focus there. A button that was only clicked keeps the focus too, and there
 * the shortcut still wins, so that Space as "stop all" works after a click.
 */
function pressesFocusedControl(e: KeyboardEvent): boolean {
  if (e.key !== 'Enter' && e.key !== ' ') return false
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false
  const target = e.target
  if (!(target instanceof Element) || !target.matches(PRESSABLE)) return false
  return modalOpen() || target.matches(':focus-visible')
}

/** Call during setup; `start` then begins listening once the project is open. */
export function useAppHotkeys(actions: HotkeyActions) {
  const projectStore = useProjectStore()
  const appSettings = useAppSettingsStore()

  let lastActionAt = 0
  /** Runs `action` unless one just ran, see {@link DOUBLE_FIRE_MS}. */
  function runOnce(action: () => void): void {
    const now = Date.now()
    if (now - lastActionAt < DOUBLE_FIRE_MS) return
    lastActionAt = now
    action()
  }

  function run(action: AppHotkeyAction): void {
    switch (action) {
      case 'save':
        actions.save()
        break
      case 'saveAs':
        actions.saveAs()
        break
      case 'undo':
        projectStore.undo()
        break
      case 'redo':
        projectStore.redo()
        break
      case 'search':
        requestSearch()
        break
      case 'stopAll':
        requestStopAll()
        break
      default: {
        // Fails to compile when APP_HOTKEY_ACTIONS gains an action that is
        // not handled above.
        const unhandled: never = action
        void unhandled
      }
    }
  }

  function soundTriggers() {
    return projectStore.configFile?.settings?.soundHotkeys || []
  }

  function onKeydown(e: KeyboardEvent): void {
    const combo = eventToCombo(e)
    if (!combo) return
    const bound = appSettings.hotkeys
    // Search is the one shortcut that also works while a text field has the focus.
    if (bound.search && bound.search === combo) {
      e.preventDefault()
      e.stopPropagation()
      runOnce(() => run('search'))
      return
    }
    if (isEditable(e.target) || isEditable(document.activeElement)) return
    if (pressesFocusedControl(e)) return
    for (const action of Object.keys(bound) as AppHotkeyAction[]) {
      if (bound[action] && bound[action] === combo) {
        e.preventDefault()
        runOnce(() => run(action))
        return
      }
    }
    // Registered with the system: the key press arrives as an event from there.
    if (appSettings.soundTriggersGlobal) return
    const hit = soundTriggers().find((row) => row.combo && row.combo === combo && row.soundId)
    if (hit) {
      e.preventDefault()
      requestPlay(hit.soundId)
    }
  }

  /** Tells the system which sound shortcuts to watch for, or none when global triggers are off. */
  async function syncGlobalSoundHotkeys(): Promise<void> {
    const bindings = soundTriggers()
      .filter((row) => row.combo && row.soundId)
      .map((row) => ({ combo: row.combo, soundId: row.soundId }))
    try {
      await invoke('set_global_sound_hotkeys', {
        enabled: !!appSettings.soundTriggersGlobal,
        bindings,
      })
    } catch (e) {
      console.error('Failed to sync global sound hotkeys', e)
    }
  }

  /** Starts listening. Resolves once the system knows the project's sound shortcuts. */
  async function start(teardown: Teardown, listen: Listen): Promise<void> {
    listen<unknown>('global_sound_hotkey', (e) => {
      if (typeof e?.payload === 'string') requestPlay(e.payload)
    })
    // In the capture phase, ahead of any field or dialog that handles keys itself.
    window.addEventListener('keydown', onKeydown, true)
    teardown.add(() => window.removeEventListener('keydown', onKeydown, true))
    await syncGlobalSoundHotkeys()
    teardown.add(watch(
      () => [
        appSettings.soundTriggersGlobal,
        projectStore.currentProjectPath,
        JSON.stringify(soundTriggers()),
      ],
      () => { void syncGlobalSoundHotkeys() },
    ))
  }

  return { runOnce, start, syncGlobalSoundHotkeys }
}
