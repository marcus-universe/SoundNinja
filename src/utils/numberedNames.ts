/** `Drum` for three sounds: `Drum 1`, `Drum 2`, `Drum 3`. */
export function numberedNames(base: string, count: number): string[] {
  const name = base.trim()
  return Array.from({ length: count }, (_, i) => `${name} ${i + 1}`)
}

/** A name without the number at its end, as a start for numbering: `Drum 2` gives `Drum`. */
export function withoutNumber(name: string): string {
  return name.replace(/\s+\d+$/, '').trim() || name.trim()
}
