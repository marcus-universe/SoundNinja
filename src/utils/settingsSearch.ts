/**
 * Matching for the search field of the settings.
 *
 * Case and accents are ignored ("e" finds "é", "a" finds "Ä"), and every
 * word of the query has to appear somewhere in the texts of a setting, in
 * any order: "player large" finds "Large player".
 */

/** Lower case without accents, with runs of white space as one space. */
export function foldText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** The words of a query, folded. An empty list matches everything. */
export function queryWords(query: string): string[] {
  const folded = foldText(query)
  return folded ? folded.split(' ') : []
}

/** Whether every word is found in one of the texts. */
export function matchesWords(words: readonly string[], texts: readonly (string | null | undefined)[]): boolean {
  if (!words.length) return true
  const haystack = foldText(texts.filter(Boolean).join(' '))
  return words.every((word) => haystack.includes(word))
}
