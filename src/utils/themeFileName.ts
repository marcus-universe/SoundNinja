/**
 * The file name a theme is saved under, without the extension.
 *
 * Letters and digits of every script stay, so "Mein Thema", "マイテーマ" and
 * "我的主题" each get a file of their own. Everything else becomes "_": path
 * separators, dots and the characters Windows refuses in a file name.
 *
 * The name is put into its composed form first: "é" typed as one character
 * and "é" pasted as a letter plus an accent are the same theme.
 */
export function themeFileName(name: string | null | undefined): string {
  const cleaned = (name ?? '').normalize('NFC').trim().replace(/[^\p{L}\p{M}\p{N}_-]/gu, '_')
  // A name of separators alone would give a file nobody can tell apart.
  return /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : 'theme'
}
