import { overlayHost } from '~/utils/overlayHost'

/** Copy text to clipboard. Web API first, textarea fallback. */
export async function copyText(text: string): Promise<boolean> {
  if (!text) return false
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch { /* fallback */ }
  try {
    const el = document.createElement('textarea')
    el.value = text
    el.setAttribute('readonly', '')
    el.style.position = 'fixed'
    el.style.left = '-9999px'
    // Into the dialog in front when one is open: the page behind it is
    // inert, and a field there can be neither selected nor copied from.
    const host = overlayHost()
    const parent = typeof host === 'string' ? document.body : host
    parent.appendChild(el)
    el.select()
    const ok = document.execCommand('copy')
    el.remove()
    return ok
  } catch {
    return false
  }
}
