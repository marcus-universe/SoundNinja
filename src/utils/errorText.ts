/**
 * What to show for something that was thrown.
 *
 * Tauri commands reject with a plain string, JavaScript throws `Error`s, and
 * a plugin now and then rejects with an object. `fallback` is the wording for
 * the case that nothing was thrown along (`null`, `undefined`).
 */
export function errorText(thrown: unknown, fallback: string): string {
  if (thrown == null) return fallback
  if (typeof thrown === 'string') return thrown
  if (thrown instanceof Error) return thrown.message || String(thrown)
  try {
    return JSON.stringify(thrown)
  } catch {
    // Circular, or a BigInt inside.
    return String(thrown)
  }
}
