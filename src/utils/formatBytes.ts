/** `bytes` as text a person reads: `820 MB`, `1,4 GB`. */
export function formatBytes(bytes: number, locale?: string): string {
  const units = ['kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const
  let value = Math.max(0, bytes) / 1000
  let at = 0
  while (value >= 1000 && at < units.length - 1) {
    value /= 1000
    at++
  }
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit: units[at],
    maximumFractionDigits: value < 10 && at > 0 ? 1 : 0,
  }).format(value)
}
