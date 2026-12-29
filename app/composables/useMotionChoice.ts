/**
 * Whether pictures of the app may move by themselves. Stands still for people
 * who asked their system for less motion or less data; the pause button of any
 * picture overrules that for the whole site.
 */
export function useMotionChoice() {
  const chosen = useState<boolean | null>('shot-loops-chosen', () => null)
  const calm = ref(false)
  const wanted = computed(() => chosen.value ?? !calm.value)
  let query: MediaQueryList | undefined

  function read() {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    calm.value = Boolean(query?.matches || connection?.saveData)
  }

  onMounted(() => {
    query = window.matchMedia('(prefers-reduced-motion: reduce)')
    read()
    query.addEventListener('change', read)
  })
  onBeforeUnmount(() => query?.removeEventListener('change', read))

  return { chosen, calm, wanted }
}
