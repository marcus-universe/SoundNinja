// Built-in theme presets (flat token sets). Default id: soundninja.

import {
  THEME_TOKEN_DEFAULTS,
  GIF_OVERLAY_DEFAULTS,
  lightenHex,
  darkenHex,
  withAlpha,
  type ThemeTokens,
  type ThemeGifOverlay,
} from '~/utils/themeTokens'
import { relativeLuminance } from '~/utils/contrast'
import type { ThemeFontId } from '~/utils/themeFonts'

/** Themes that belong together. The settings show each as a section, in this order. */
export const THEME_FAMILIES = ['soundninja', 'catppuccin', 'rose-pine', 'tokyo-night', 'neon', 'classic'] as const
/** One of the {@link THEME_FAMILIES}. */
export type ThemeFamily = (typeof THEME_FAMILIES)[number]

/**
 * A built-in theme: the id the project setting `theme` stores, the name the
 * theme lists show, the full set of colors, the font, and the strength of the
 * color wash over image buttons that goes with them.
 */
export type ThemePreset = {
  id: string
  label: string
  family: ThemeFamily
  font: ThemeFontId
  tokens: ThemeTokens
  extras: ThemeGifOverlay
}

function preset(
  id: string,
  label: string,
  family: ThemeFamily,
  font: ThemeFontId,
  partial: Partial<ThemeTokens> & Pick<ThemeTokens, 'primaryColor' | 'bg' | 'btnBg'>,
  overlay: Partial<ThemeGifOverlay> = {}
): ThemePreset {
  const primary = partial.primaryColor
  const btnBg = partial.btnBg
  const btnText = partial.btnText ?? '#eeeeee'
  const bg = partial.bg
  const tokens: ThemeTokens = {
    ...THEME_TOKEN_DEFAULTS,
    primaryColor: primary,
    primaryHover: partial.primaryHover ?? lightenHex(primary),
    bg,
    bg2: partial.bg2 ?? darkenHex(bg),
    btnBg,
    btnBgHover: partial.btnBgHover ?? lightenHex(btnBg),
    btnText,
    btnTextHover: partial.btnTextHover ?? primary,
    btnBorder: partial.btnBorder ?? primary,
    btnBorderHover: partial.btnBorderHover ?? lightenHex(primary),
    tabBg: partial.tabBg ?? withAlpha(primary, 0.2),
    tabBgHover: partial.tabBgHover ?? withAlpha(primary, 0.4),
    tabText: partial.tabText ?? btnText,
    tabTextHover: partial.tabTextHover ?? btnText,
    tabBorder: partial.tabBorder ?? primary,
    tabBorderHover: partial.tabBorderHover ?? lightenHex(primary),
  }
  return {
    id,
    label,
    family,
    font,
    tokens,
    extras: { ...GIF_OVERLAY_DEFAULTS, ...overlay },
  }
}

/** Whether a theme is a light one, by its background. */
export function isLightTheme(tokens: Pick<ThemeTokens, 'bg'>): boolean {
  return relativeLuminance(tokens.bg) > 0.4
}

/**
 * The built-in themes, in the order the settings and the Theme Creator list
 * them. The ids are stored in project files: a project whose id is no longer
 * found here opens with the default theme (see `normalizeThemeId`).
 */
export const THEME_PRESETS: ThemePreset[] = [
  preset('soundninja', 'Sound Ninja', 'soundninja', 'nunito', {
    primaryColor: '#00d4ff',
    bg: '#222831',
    bg2: '#1a1e25',
    btnBg: '#363f4d',
    btnBgHover: '#434e5f',
    btnText: '#eeeeee',
  }, { gifOverlay: 0.72, gifOverlayHover: 0.38 }),
  preset('soundninja-light', 'Sound Ninja Light', 'soundninja', 'nunito', {
    primaryColor: '#0088aa',
    bg: '#eeeeee',
    bg2: '#d4d4d4',
    btnBg: '#7184a2',
    btnBgHover: '#8294b0',
    btnText: '#ffffff',
    tabText: '#222831',
    tabTextHover: '#222831',
  }, { gifOverlay: 0.55, gifOverlayHover: 0.22 }),
  // Catppuccin: https://github.com/catppuccin/palette (MIT)
  preset('catppuccin-latte', 'Catppuccin Latte', 'catppuccin', 'quicksand', {
    primaryColor: '#8839ef',
    primaryHover: '#7027d1',
    bg: '#eff1f5',
    bg2: '#dce0e8',
    btnBg: '#ccd0da',
    btnBgHover: '#e6e9ef',
    btnText: '#4c4f69',
    btnBorderHover: '#7027d1',
    tabBorderHover: '#7027d1',
    btnTextHover: '#7027d1',
    tabBgHover: '#8839ef4d',
  }, { gifOverlay: 0.80, gifOverlayHover: 0.45 }),
  preset('catppuccin-frappe', 'Catppuccin Frappé', 'catppuccin', 'quicksand', {
    primaryColor: '#ca9ee6',
    bg: '#303446',
    bg2: '#292c3c',
    btnBg: '#414559',
    btnBgHover: '#51576d',
    btnText: '#c6d0f5',
    btnTextHover: '#f2d5cf',
    tabBgHover: '#ca9ee64d',
  }, { gifOverlay: 0.74, gifOverlayHover: 0.38 }),
  preset('catppuccin-macchiato', 'Catppuccin Macchiato', 'catppuccin', 'quicksand', {
    primaryColor: '#c6a0f6',
    bg: '#24273a',
    bg2: '#1e2030',
    btnBg: '#363a4f',
    btnBgHover: '#494d64',
    btnText: '#cad3f5',
    btnTextHover: '#f4dbd6',
    tabBgHover: '#c6a0f64d',
  }, { gifOverlay: 0.74, gifOverlayHover: 0.38 }),
  preset('catppuccin-mocha', 'Catppuccin Mocha', 'catppuccin', 'quicksand', {
    primaryColor: '#cba6f7',
    bg: '#1e1e2e',
    bg2: '#181825',
    btnBg: '#313244',
    btnBgHover: '#45475a',
    btnText: '#cdd6f4',
    btnTextHover: '#f5e0dc',
  }, { gifOverlay: 0.74, gifOverlayHover: 0.38 }),
  // Rosé Pine: https://rosepinetheme.com/palette (MIT)
  preset('rose-pine', 'Rosé Pine', 'rose-pine', 'dm-sans', {
    primaryColor: '#ebbcba',
    bg: '#191724',
    bg2: '#12101b',
    btnBg: '#26233a',
    btnBgHover: '#403d52',
    btnText: '#e0def4',
    btnTextHover: '#f6c177',
  }, { gifOverlay: 0.74, gifOverlayHover: 0.38 }),
  preset('rose-pine-moon', 'Rosé Pine Moon', 'rose-pine', 'dm-sans', {
    primaryColor: '#ea9a97',
    bg: '#232136',
    bg2: '#1b192a',
    btnBg: '#393552',
    btnBgHover: '#44415a',
    btnText: '#e0def4',
    btnTextHover: '#f6c177',
  }, { gifOverlay: 0.74, gifOverlayHover: 0.38 }),
  preset('rose-pine-dawn', 'Rosé Pine Dawn', 'rose-pine', 'dm-sans', {
    primaryColor: '#b4637a',
    primaryHover: '#964d63',
    bg: '#faf4ed',
    bg2: '#f2e9e1',
    btnBg: '#dfdad9',
    btnBgHover: '#fffaf3',
    btnText: '#464261',
    btnTextHover: '#964d63',
    btnBorderHover: '#964d63',
    tabBorderHover: '#964d63',
  }, { gifOverlay: 0.80, gifOverlayHover: 0.45 }),
  // Tokyo Night: https://github.com/tokyo-night/tokyo-night-vscode-theme (MIT)
  preset('tokyo-night', 'Tokyo Night', 'tokyo-night', 'space-grotesk', {
    primaryColor: '#7aa2f7',
    bg: '#1a1b26',
    bg2: '#16161e',
    btnBg: '#292e42',
    btnBgHover: '#3b4261',
    btnText: '#c0caf5',
    btnTextHover: '#7dcfff',
  }, { gifOverlay: 0.74, gifOverlayHover: 0.38 }),
  preset('tokyo-night-storm', 'Tokyo Night Storm', 'tokyo-night', 'space-grotesk', {
    primaryColor: '#bb9af7',
    bg: '#24283b',
    bg2: '#1f2335',
    btnBg: '#343a55',
    btnBgHover: '#414868',
    btnText: '#c0caf5',
    btnTextHover: '#7dcfff',
    tabBgHover: '#bb9af74d',
  }, { gifOverlay: 0.74, gifOverlayHover: 0.38 }),
  preset('tokyo-night-light', 'Tokyo Night Light', 'tokyo-night', 'space-grotesk', {
    primaryColor: '#2959aa',
    primaryHover: '#1f4687',
    bg: '#e6e7ed',
    bg2: '#d6d8df',
    btnBg: '#cbcdd6',
    btnBgHover: '#f2f3f7',
    btnText: '#343b59',
    btnBorderHover: '#1f4687',
    tabBorderHover: '#1f4687',
  }, { gifOverlay: 0.80, gifOverlayHover: 0.45 }),
  preset('nightcall', 'Nightcall', 'neon', 'exo-2', {
    primaryColor: '#c4a7f8',
    bg: '#202133',
    bg2: '#1a1b2a',
    btnBg: '#2c2d47',
    btnBgHover: '#3a3b5c',
    btnText: '#e6dafb',
    btnBorder: '#7777a7',
    btnBorderHover: '#c4a7f8',
    tabBorder: '#7777a7',
    tabBorderHover: '#c4a7f8',
  }, { gifOverlay: 0.74, gifOverlayHover: 0.38 }),
  preset('synthwave', 'Synthwave', 'neon', 'oxanium', {
    primaryColor: '#ff7edb',
    bg: '#262335',
    bg2: '#1c1829',
    btnBg: '#372d54',
    btnBgHover: '#46376b',
    btnText: '#f4eefc',
    btnTextHover: '#fede5d',
    btnBorderHover: '#fede5d',
    tabBorderHover: '#72f1b8',
  }, { gifOverlay: 0.74, gifOverlayHover: 0.38 }),
  preset('redline', 'Redline', 'neon', 'saira-semi-condensed', {
    primaryColor: '#ff3b30',
    primaryHover: '#ff8a1f',
    bg: '#0e0e10',
    bg2: '#070708',
    btnBg: '#1f1f23',
    btnBgHover: '#33201f',
    btnText: '#ffffff',
    btnTextHover: '#ff9d3d',
    btnBorderHover: '#ff8a1f',
    tabBorderHover: '#ff8a1f',
  }, { gifOverlay: 0.72, gifOverlayHover: 0.34 }),
  preset('matrix', 'Matrix', 'neon', 'ibm-plex-mono', {
    primaryColor: '#00e03c',
    bg: '#020602',
    bg2: '#010301',
    btnBg: '#0a180a',
    btnBgHover: '#143014',
    btnText: '#b4f5b4',
  }, { gifOverlay: 0.74, gifOverlayHover: 0.36 }),
  preset('solarized', 'Solarized', 'classic', 'source-sans-3', {
    primaryColor: '#268bd2',
    bg: '#002b36',
    bg2: '#001f28',
    btnBg: '#073642',
    btnBgHover: '#0a4a5a',
    btnText: '#93a1a1',
    btnTextHover: '#268bd2',
  }, { gifOverlay: 0.78, gifOverlayHover: 0.42 }),
  preset('monokai', 'Monokai', 'classic', 'fira-sans', {
    primaryColor: '#a6e22e',
    bg: '#272822',
    bg2: '#1d1e19',
    btnBg: '#3e3d32',
    btnBgHover: '#49483e',
    btnText: '#f8f8f2',
    btnTextHover: '#a6e22e',
  }, { gifOverlay: 0.70, gifOverlayHover: 0.36 }),
  preset('dracula', 'Dracula', 'classic', 'outfit', {
    primaryColor: '#bd93f9',
    bg: '#282a36',
    bg2: '#1e2029',
    btnBg: '#44475a',
    btnBgHover: '#565a73',
    btnText: '#f8f8f2',
    btnTextHover: '#bd93f9',
  }, { gifOverlay: 0.74, gifOverlayHover: 0.38 }),
  preset('nord', 'Nord', 'classic', 'inter', {
    primaryColor: '#88c0d0',
    bg: '#2e3440',
    bg2: '#22272f',
    btnBg: '#3b4252',
    btnBgHover: '#434c5e',
    btnText: '#eceff4',
    btnTextHover: '#88c0d0',
  }, { gifOverlay: 0.74, gifOverlayHover: 0.40 }),
  preset('gruvbox', 'Gruvbox', 'classic', 'ibm-plex-sans', {
    primaryColor: '#fabd2f',
    bg: '#282828',
    bg2: '#1e1e1e',
    btnBg: '#3c3836',
    btnBgHover: '#504945',
    btnText: '#ebdbb2',
    btnTextHover: '#fabd2f',
  }, { gifOverlay: 0.70, gifOverlayHover: 0.34 }),
  preset('cobalt', 'Cobalt', 'classic', 'titillium-web', {
    primaryColor: '#ff9d00',
    bg: '#193549',
    bg2: '#132837',
    btnBg: '#1f4662',
    btnBgHover: '#29587a',
    btnText: '#ffffff',
    btnTextHover: '#ff9d00',
  }, { gifOverlay: 0.68, gifOverlayHover: 0.32 }),
]

/** The preset a missing, unknown or legacy theme id falls back to. */
export const DEFAULT_THEME_ID = 'soundninja'

const LEGACY_THEME_IDS = new Set([
  'dark-cyan',
  'dark-purple',
  'dark-orange',
  'dark-green',
  'dark-pink',
])

/** The built-in theme with this id. Undefined for `custom`, for a theme file (`file:<name>`) and for an id that is not known. */
export function getPreset(id: string): ThemePreset | undefined {
  return THEME_PRESETS.find((p) => p.id === id)
}

/** Resolve a persisted theme id; legacy dark-* ids → soundninja. */
export function normalizeThemeId(id: string | undefined | null): string {
  if (!id) return DEFAULT_THEME_ID
  if (LEGACY_THEME_IDS.has(id)) return DEFAULT_THEME_ID
  if (id === 'custom' || id.startsWith('file:')) return id
  if (getPreset(id)) return id
  return DEFAULT_THEME_ID
}
