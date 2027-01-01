<template>
  <section>
    <h2 class="settings-content__title">{{ $t('settings.tabs.appearance') }}</h2>

    <SettingsSubtabs tab="appearance" :label="$t('settings.tabs.appearance')">
      <SettingsSection sub="theme" :title="$t('settings.appearance.theme')" heading="search">
        <SettingRow
          v-slot="{ labelId }"
          :label="$t('settings.appearance.theme')"
          :hint="$t('settings.appearance.themeHint')"
          :keywords="themeNames"
          layout="stacked"
          project
        >
          <ThemePicker :model-value="selectedTheme" :own="ownThemes" :labelledby="labelId" @update:model-value="pickTheme">
            <button
              v-if="!isRemote"
              type="button"
              class="settings-btn settings-btn--primary settings-btn--labelled"
              @click="openThemeCreator"
            >
              <Icons icon="palette" custom-class="settings-btn-icon" />
              {{ $t('settings.appearance.openThemeCreator') }}
            </button>
          </ThemePicker>
        </SettingRow>

        <SettingRow
          v-if="selectedTheme === 'custom' && !isRemote"
          :label="$t('settings.appearance.customCss')"
          :hint="$t('settings.appearance.importCssHint')"
          layout="stacked"
        >
          <div class="settings-row">
            <button type="button" class="settings-btn" @click="importCustomCssFile">
              {{ $t('settings.appearance.importCssFile') }}
            </button>
          </div>
          <p v-if="importError" class="settings-error" role="alert">{{ importError }}</p>
          <p v-if="importSuccess" class="settings-success" role="status">{{ importSuccess }}</p>
        </SettingRow>
      </SettingsSection>

      <SettingsSection sub="window" :title="$t('settings.appearance.window')" heading="search">
        <SettingRow :label="$t('settings.appearance.navbarSide')" layout="field">
          <UISelect
            :model-value="appSettings.navbarSide"
            :options="navbarSideOptions"
            @update:model-value="(v) => appSettings.setNavbarSide(v === 'right' ? 'right' : 'left')"
          />
        </SettingRow>

        <SettingRow
          v-if="!isRemote"
          :label="$t('settings.appearance.hideTitlebar')"
          :hint="$t('settings.appearance.hideTitlebarHint')"
        >
          <UICheckbox :model-value="!!appSettings.hideTitlebar || hideTitlebarWarnOpen" @update:model-value="onHideTitlebar" />
        </SettingRow>

        <SettingRow
          v-if="!isRemote && !appSettings.hideTitlebar"
          :label="$t('settings.appearance.systemTitlebar')"
          :hint="$t('settings.appearance.systemTitlebarHint')"
        >
          <UICheckbox v-model="systemTitlebar" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection sub="buttons" :title="$t('settings.appearance.buttons')" heading="search">
        <SettingRow
          :label="$t('settings.appearance.basicButtonColors')"
          :hint="$t('settings.appearance.basicButtonColorsHint')"
        >
          <UICheckbox v-model="basicButtonColors" />
        </SettingRow>

        <SettingRow
          :label="$t('settings.appearance.uniformButtonHeight')"
          :hint="$t('settings.appearance.uniformButtonHeightHint')"
          project
        >
          <UICheckbox v-model="uniformButtonHeight" />
        </SettingRow>

        <SettingRow
          :label="$t('settings.appearance.fitButtonWidth')"
          :hint="$t('settings.appearance.fitButtonWidthHint')"
          project
        >
          <UICheckbox v-model="fitButtonWidth" />
        </SettingRow>

        <SettingRow :label="$t('settings.appearance.showTagBadges')" :hint="$t('settings.appearance.showTagBadgesHint')">
          <UICheckbox v-model="showTagBadges" />
        </SettingRow>

        <SettingRow
          :label="$t('settings.appearance.showGifTitleChip')"
          :hint="$t('settings.appearance.showGifTitleChipHint')"
        >
          <UICheckbox v-model="gifTitleChip" />
        </SettingRow>

        <SettingRow
          :label="$t('settings.appearance.gifPlayOnHover')"
          :hint="$t('settings.appearance.gifPlayOnHoverHint')"
          keywords="GIF"
          project
        >
          <UICheckbox v-model="gifPlayOnHover" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection sub="player" :title="$t('settings.appearance.player')" heading="search">
        <SettingRow :label="$t('settings.appearance.showPlayer')" :hint="$t('settings.appearance.showPlayerHint')" project>
          <UICheckbox v-model="showPlayer" />
        </SettingRow>

        <SettingRow
          v-if="showPlayer"
          :label="$t('settings.appearance.playerLarge')"
          :hint="$t('settings.appearance.playerLargeHint')"
          project
        >
          <UICheckbox v-model="playerLarge" />
        </SettingRow>

        <SettingRow
          v-if="showPlayer"
          :label="$t('settings.appearance.showWaveform')"
          :hint="$t('settings.appearance.showWaveformHint')"
          project
        >
          <UICheckbox v-model="showWaveform" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection sub="interface" :title="$t('settings.appearance.interface')" heading="search">
        <SettingRow
          :label="$t('settings.appearance.tabTransition')"
          :hint="$t('settings.appearance.tabTransitionHint')"
          layout="field"
          project
        >
          <UISelect
            :model-value="tabTransition"
            :options="tabTransitionOptions"
            @update:model-value="(v) => (tabTransition = normalizeTabTransition(v))"
          />
        </SettingRow>

        <SettingRow :label="$t('settings.appearance.navbarTooltips')" :hint="$t('settings.appearance.navbarTooltipsHint')">
          <UICheckbox v-model="navbarTooltips" />
        </SettingRow>
      </SettingsSection>
    </SettingsSubtabs>

    <DialogField
      v-if="hideTitlebarWarnOpen"
      :title="$t('settings.appearance.hideTitlebarWarnTitle')"
      @close="hideTitlebarWarnOpen = false"
    >
      <p class="dialog-text">{{ $t('settings.appearance.hideTitlebarWarnText') }}</p>
      <UICheckbox v-model="hideTitlebarDontRemind" class="hide-titlebar-dont-remind">
        {{ $t('settings.appearance.hideTitlebarDontRemind') }}
      </UICheckbox>
      <div class="flex_c_h gap1 dialog-actions">
        <UIButton @click="confirmHideTitlebar">{{ $t('settings.appearance.hideTitlebarWarnConfirm') }}</UIButton>
        <UIButton autofocus @click="hideTitlebarWarnOpen = false">{{ $t('dialog.cancel') }}</UIButton>
      </div>
    </DialogField>

    <DialogField
      v-if="nameDialogOpen"
      :title="$t('settings.appearance.themeNoNameTitle')"
      :error-message="nameDialogError"
      @close="closeNameDialog"
    >
      <p id="theme-name-hint" class="settings-hint">{{ $t('settings.appearance.themeNoNameHint') }}</p>
      <input
        v-model="nameDialogInput"
        type="text"
        class="settings-input"
        aria-describedby="theme-name-hint"
        :aria-label="$t('settings.appearance.themeNamePlaceholder')"
        :placeholder="$t('settings.appearance.themeNamePlaceholder')"
        @keydown.enter="onNameEnter"
      >
      <div class="settings-row" style="margin-top: 0.75rem">
        <button
          type="button"
          class="settings-btn settings-btn--primary"
          :disabled="!nameDialogInput.trim()"
          @click="confirmNameDialog"
        >
          {{ $t('settings.appearance.themeNoNameConfirm') }}
        </button>
      </div>
    </DialogField>
  </section>
</template>

<script setup lang="ts">
import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { normalizeTabTransition } from '~/utils/db'
import { joinOsPath } from '~/utils/pathPortability'
import { isRemote } from '~/utils/runtime'
import { openSecondaryWindow, THEME_CREATOR } from '~/utils/secondaryWindows'
import { cssCard, type ThemeCard } from '~/utils/themeCards'
import { themeFileName } from '~/utils/themeFileName'
import { DEFAULT_THEME_ID, getPreset, normalizeThemeId, THEME_PRESETS } from '~/utils/themePresets'
import { parseThemeName } from '~/utils/themeTokens'

const { t } = useI18n()
const appStore = useAppStore()
const projectStore = useProjectStore()
const appSettings = useAppSettingsStore()
const { applyProjectTheme } = useAppTheme()

// ── Bound settings ─────────────────────────────────────────────────────────
const uniformButtonHeight = projectSetting('uniformButtonHeight', offUnlessOn)
const fitButtonWidth = projectSetting('fitButtonWidth', offUnlessOn)
const tabTransition = projectSetting('tabTransition', normalizeTabTransition)
const gifPlayOnHover = projectSetting('gifPlayOnHover', onUnlessOff)
const showPlayer = projectSetting('showPlayer', onUnlessOff)
const playerLarge = projectSetting('playerLarge', offUnlessOn)
const showWaveform = projectSetting('showWaveform', onUnlessOff)
const basicButtonColors = bindSetting(() => !!appSettings.basicButtonColors, (v: boolean) => appSettings.setBasicButtonColors(v))
const showTagBadges = bindSetting(() => appSettings.showTagBadges !== false, (v: boolean) => appSettings.setShowTagBadges(v))
const gifTitleChip = bindSetting(() => appSettings.gifTitleChip !== false, (v: boolean) => appSettings.setGifTitleChip(v))
const navbarTooltips = bindSetting(() => appSettings.navbarTooltips !== false, (v: boolean) => appSettings.setNavbarTooltips(v))
const systemTitlebar = bindSetting(
  () => appSettings.titlebarMode === 'system',
  (v: boolean) => appSettings.setTitlebarMode(v ? 'system' : 'styled'),
)

const navbarSideOptions = computed(() => [
  { value: 'left', label: t('settings.appearance.navbarLeft') },
  { value: 'right', label: t('settings.appearance.navbarRight') },
])

const tabTransitionOptions = computed(() => [
  { value: 'slide', label: t('settings.appearance.tabTransitionSlide') },
  { value: 'fade', label: t('settings.appearance.tabTransitionFade') },
  { value: 'stagger', label: t('settings.appearance.tabTransitionStagger') },
  { value: 'none', label: t('settings.appearance.tabTransitionNone') },
])

// ── Title bar: hiding it asks first, unless that was switched off ──────────
const hideTitlebarWarnOpen = ref(false)
const hideTitlebarDontRemind = ref(false)

async function onHideTitlebar(on: boolean) {
  if (on && !appSettings.hideTitlebarSkipWarn) {
    hideTitlebarDontRemind.value = false
    hideTitlebarWarnOpen.value = true
    return
  }
  await appSettings.setHideTitlebar(on)
}

async function confirmHideTitlebar() {
  hideTitlebarWarnOpen.value = false
  if (hideTitlebarDontRemind.value) await appSettings.setHideTitlebarSkipWarn(true)
  await appSettings.setHideTitlebar(true)
}

// ── Theme ──────────────────────────────────────────────────────────────────
const savedThemes = ref<ThemeCard[]>([])
const importError = ref('')
const importSuccess = ref('')

const selectedTheme = computed(() => normalizeThemeId(projectStore.configFile?.settings?.theme ?? DEFAULT_THEME_ID))

/** The user's own themes. A browser cannot read them, except for the CSS in the project. */
const ownThemes = computed(() => [
  ...savedThemes.value,
  cssCard('custom', t('settings.appearance.customCssOption'), projectStore.configFile?.settings?.customCss ?? ''),
])

/** The settings search finds the row by the name of any theme. */
const themeNames = computed(() => [...THEME_PRESETS, ...savedThemes.value].map((theme) => theme.label).join(' '))

async function openThemeCreator() {
  try {
    await openSecondaryWindow(THEME_CREATOR)
  } catch (e) {
    console.error('Failed to open Theme Creator window', e)
  }
  appStore.setActiveOverlay(null)
}

function pickTheme(id: string) {
  projectStore.setTheme(id)
  const preset = getPreset(id)
  if (preset) projectStore.setThemeColors(preset.tokens)
  // In a browser the main window sends the theme back once it shows it.
  // Here also for a theme that was picked already: its file may be a new one.
  if (!isRemote) void applyProjectTheme()
}

async function loadSavedThemes() {
  if (isRemote) return
  try {
    await invoke('make_dir_abs', { path: appSettings.themesPath })
    const files = await invoke<string[]>('list_dir_files_abs', { dir: appSettings.themesPath, exts: ['css'] })
    savedThemes.value = await Promise.all(files.map(async (file) => {
      // One that cannot be read is listed all the same, in the default colors.
      const css = await invoke<string>('read_text_file_abs', { path: joinOsPath(appSettings.themesPath, file) }).catch(() => '')
      return cssCard(`file:${file}`, file.replace(/\.css$/i, ''), css)
    }))
  } catch {
    savedThemes.value = []
  }
}

// A theme file without a name in it asks for one.
const nameDialogOpen = ref(false)
const nameDialogInput = ref('')
const nameDialogError = ref('')
const pendingCss = ref('')

async function importCustomCssFile() {
  importError.value = ''
  importSuccess.value = ''
  try {
    const filePath = await open({
      multiple: false,
      title: t('native.importThemeCss'),
      filters: [{ name: t('native.filterThemes'), extensions: ['css'] }],
    })
    if (!filePath) return
    const css = await invoke<string>('read_text_file_abs', { path: filePath as string })
    if (!css.includes('--')) {
      importError.value = t('settings.appearance.notCompatibleTheme')
      return
    }
    const name = parseThemeName(css)
    if (name) {
      await saveImportedTheme(css, name)
      return
    }
    pendingCss.value = css
    nameDialogInput.value = ''
    nameDialogError.value = ''
    nameDialogOpen.value = true
  } catch (e) {
    importError.value = t('settings.appearance.themeImportFailed', { error: String(e) })
  }
}

async function saveImportedTheme(css: string, name: string) {
  const safeName = themeFileName(name)
  await invoke('make_dir_abs', { path: appSettings.themesPath })
  await invoke('write_text_file_abs', { path: joinOsPath(appSettings.themesPath, `${safeName}.css`), contents: css })
  importSuccess.value = t('settings.appearance.importSuccess')
  await loadSavedThemes()
  pickTheme(`file:${safeName}.css`)
}

function onNameEnter(e: KeyboardEvent) {
  // A key that ends an input method's composition is not a confirmation.
  if (e.isComposing) return
  confirmNameDialog()
}

async function confirmNameDialog() {
  const name = nameDialogInput.value.trim()
  if (!name) {
    nameDialogError.value = t('settings.appearance.themeNameRequired')
    return
  }
  try {
    await saveImportedTheme(`/* SoundNinja Theme: ${name} */\n${pendingCss.value}`, name)
    closeNameDialog()
  } catch (e) {
    nameDialogError.value = t('settings.appearance.themeSaveFailed', { error: String(e) })
  }
}

function closeNameDialog() {
  nameDialogOpen.value = false
  pendingCss.value = ''
  nameDialogInput.value = ''
  nameDialogError.value = ''
}

onMounted(loadSavedThemes)
</script>
