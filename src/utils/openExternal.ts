import { invoke } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'

/** Klipy's site. The "powered by" credit in the GIF picker opens it. */
export const KLIPY_HOME_URL = 'https://klipy.com'
/** Klipy's partner site, where a user creates the API key the app asks for. */
export const KLIPY_PARTNER_URL = 'https://partner.klipy.com'
/** Klipy's getting-started guide, linked next to the API key setting. */
export const KLIPY_DOCS_URL = 'https://docs.klipy.com/getting-started'
/** GifSnap's site, linked from the GIF picker. */
export const GIFSNAP_HOME_URL = 'https://gifsnap.com'

/** Open https URL in the OS browser — never the app WebView. */
export async function openInSystemBrowser(url: string): Promise<void> {
  try {
    await invoke('open_external_url', { url })
  } catch (e1) {
    try {
      await openUrl(url)
    } catch (e2) {
      console.error('open_external_url failed', e1, e2)
    }
  }
}
