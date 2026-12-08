import { isApplyingRemote } from '~/utils/webuiHost'
import { isRemote } from '~/utils/runtime'

const JSON_ACTIONS = new Set([
  'renameSound', 'removeSound', 'setSoundVolume', 'setSoundLoop', 'setSoundLoopByPath',
  'setSoundColor', 'setSoundGif', 'setSoundTabs', 'setSoundColorMany', 'setSoundTabsMany',
  'removeSoundsMany', 'reorderSounds', 'addTab', 'removeTab', 'renameTab', 'setTabColor',
  'reorderTabs', 'addSeparator', 'removeSeparator', 'setSeparatorPosition', 'updateSeparator',
  'setTabButtonAlign', 'applyBoardLayout', 'setTheme', 'setCustomCss', 'setOutSource',
  'setStopOnRetrigger', 'setOverlapSounds', 'setCacheConfig', 'setOutputVolume', 'setOutputHost',
  'setAsioChannels', 'setUniformButtonHeight', 'setAllowReorder', 'setGifPlayOnHover',
  'setPreloadGifs', 'setSetting', 'setThemeColors', 'addTag', 'removeTag', 'updateTag',
  'setSoundTags', 'toggleSoundTag', 'persistSelectedTagIds', 'setSortMode', 'setActiveSound',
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

/** Id of the project store, exactly as `defineStore` names it. */
const PROJECT_STORE_ID = 'JsonHandeling'
/**
 * Name of that store in messages to the desktop. The server only passes on
 * actions of stores it knows by this name (`action_allowed` in
 * `src-tauri/src/webui/mod.rs`).
 */
const PROJECT_STORE_WIRE_NAME = 'jsonHandeling'

export default defineNuxtPlugin(() => {
  if (!isRemote) return
  const pinia = usePinia()
  pinia.use(({ store }) => {
    if (store.$id === PROJECT_STORE_ID) {
      store.persistNow = async () => { store.dirty = false }
    }
    const allow = store.$id === PROJECT_STORE_ID
      ? JSON_ACTIONS
      : store.$id === 'appSettings'
        ? SETTINGS_ACTIONS
        : null
    if (!allow) return
    const wireName = store.$id === PROJECT_STORE_ID ? PROJECT_STORE_WIRE_NAME : store.$id
    store.$onAction(({ name, args }) => {
      if (isApplyingRemote() || !allow.has(name)) return
      const send = (window as Window & { __SN_WEBUI_SEND__?: (msg: unknown) => void }).__SN_WEBUI_SEND__
      send?.({ type: 'action', store: wireName, name, args: plainArgs(args) })
    })
  })
})
