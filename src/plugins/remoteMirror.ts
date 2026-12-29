import { isApplyingRemote } from '~/utils/webuiHost'
import { isRemote } from '~/utils/runtime'

const PROJECT_ACTIONS = new Set([
  'renameSound', 'removeSound', 'setSoundVolume', 'setSoundLoop', 'setSoundLoopByPath',
  'setSoundColor', 'setSoundGif', 'setSoundTabs', 'setSoundColorMany', 'setSoundTabsMany',
  'removeSoundsMany', 'reorderSounds', 'addTab', 'removeTab', 'renameTab', 'setTabColor',
  'reorderTabs', 'addSeparator', 'removeSeparator', 'setSeparatorPosition', 'updateSeparator',
  'moveSoundsToGroup', 'setTabButtonAlign', 'applyBoardLayout', 'setTheme', 'setCustomCss', 'setOutSource',
  'setStopOnRetrigger', 'setOverlapSounds', 'setCacheConfig', 'setOutputVolume', 'setOutputHost',
  'setAsioChannels', 'setUniformButtonHeight', 'setAllowReorder', 'setGifPlayOnHover',
  'setPreloadGifs', 'setSetting', 'setThemeColors', 'addTag', 'removeTag', 'updateTag',
  'setSoundTags', 'toggleSoundTag', 'persistSelectedTagIds', 'persistSelectedFileTypes', 'setSortMode', 'setActiveSound',
  'ReturnStatusAll', 'undo', 'redo',
])

const SETTINGS_ACTIONS = new Set([
  'setNavbarSide', 'setNavbarTooltips', 'setShowTagBadges', 'setGifTitleChip', 'setBasicButtonColors',
  'setOutputSource', 'setOutputHost', 'setOutputVolume', 'setInputSource', 'setInputHost', 'setInputVolume',
  'setAsioOutputChannels', 'setAsioInputChannels', 'setAsioChannels', 'setHotkeys', 'setAppHotkey',
  'setSoundTriggersGlobal', 'setTitlebarMode', 'setHideTitlebar', 'setCheckUpdatesOnStart',
])

function plainArgs(args: unknown[]) {
  try { return JSON.parse(JSON.stringify(args)) } catch { return [] }
}

/**
 * Id of the project store, exactly as `defineStore` names it. Messages to the
 * desktop name a store by its id, and the server only passes on actions of
 * stores it knows by that name (`action_allowed` in
 * `src-tauri/src/webui/mod.rs`).
 */
const PROJECT_STORE_ID = 'project'

export default defineNuxtPlugin(() => {
  if (!isRemote) return
  const pinia = usePinia()
  pinia.use(({ store }) => {
    if (store.$id === PROJECT_STORE_ID) {
      store.persistNow = async () => { store.dirty = false }
    }
    const allow = store.$id === PROJECT_STORE_ID
      ? PROJECT_ACTIONS
      : store.$id === 'appSettings'
        ? SETTINGS_ACTIONS
        : null
    if (!allow) return
    store.$onAction(({ name, args }) => {
      if (isApplyingRemote() || !allow.has(name)) return
      const send = (window as Window & { __SN_WEBUI_SEND__?: (msg: unknown) => void }).__SN_WEBUI_SEND__
      send?.({ type: 'action', store: store.$id, name, args: plainArgs(args) })
    })
  })
})
