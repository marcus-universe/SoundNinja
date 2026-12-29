/**
 * Whether the window is too narrow to show the filters beside the board.
 * They then open as a dialog over it. The width is the same as in
 * `_filter-panel.scss`.
 */
import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

const NARROW = '(max-width: 899px)'

export function isNarrowWindow(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.(NARROW).matches
}

/** The same, kept up to date for as long as the component is mounted. */
export function useNarrowWindow(): Ref<boolean> {
  const narrow = ref(isNarrowWindow())
  const query = typeof window === 'undefined' ? null : window.matchMedia?.(NARROW)
  const update = () => { narrow.value = isNarrowWindow() }
  onMounted(() => query?.addEventListener('change', update))
  onBeforeUnmount(() => query?.removeEventListener('change', update))
  return narrow
}
