/** Languages the interface is translated into. Each has a file in `i18n/locales/`; `en` is the fallback. */
export const APP_LOCALES = ['en', 'de', 'es', 'fr', 'ja', 'zh-Hans'] as const

/** Code of one supported language. */
export type AppLocale = (typeof APP_LOCALES)[number]

/**
 * Exact, case-sensitive match against `APP_LOCALES`: `de-DE` and `zh-hans`
 * do not pass. For tags from the OS or the installer use `resolveAppLocale`.
 */
export function isAppLocale(value: string | null | undefined): value is AppLocale {
  return !!value && (APP_LOCALES as readonly string[]).includes(value)
}

/** Map OS / installer language tags onto a supported locale. */
export function resolveAppLocale(raw: string | null | undefined, fallback: AppLocale = 'en'): AppLocale {
  if (!raw) return fallback
  const lower = raw.trim().toLowerCase().replace('_', '-')
  if (isAppLocale(raw)) return raw
  if (lower.startsWith('zh')) return 'zh-Hans'
  const short = lower.split('-')[0]
  if (isAppLocale(short)) return short
  return fallback
}
