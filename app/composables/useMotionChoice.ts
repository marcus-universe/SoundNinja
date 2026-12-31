/**
 * What may move by itself. The pause button of any picture decides for the
 * whole site; until someone presses it:
 * - `loops`, the small silent loops in the pictures, play for everyone except
 *   people who asked their browser for less data;
 * - `wanted`, movement across the page such as the turning carousel, also
 *   rests for people who asked their system for less motion.
 */
export function useMotionChoice() {
  const chosen = useState<boolean | null>('shot-loops-chosen', () => null)
  const calm = ref(false)
  const saving = ref(false)
  const wanted = computed(() => chosen.value ?? !calm.value)
  const loops = computed(() => chosen.value ?? !saving.value)
  let query: MediaQueryList | undefined

  function read() {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    saving.value = Boolean(connection?.saveData)
    calm.value = Boolean(query?.matches || saving.value)
  }

  onMounted(() => {
    query = window.matchMedia('(prefers-reduced-motion: reduce)')
    read()
    query.addEventListener('change', read)
  })
  onBeforeUnmount(() => query?.removeEventListener('change', read))

  return { chosen, calm, wanted, loops }
}
