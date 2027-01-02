import { THEMES } from './themes'

/**
 * Pictures of the app that also exist as a silent loop, because something
 * moves there. Each picture is the first frame of its loop.
 */
export const SHOT_LOOPS: Record<string, string> = {
  '/screenshots/board.webp': '/screenshots/board.webm',
  '/screenshots/tabs.webp': '/screenshots/tabs.webm',
  '/screenshots/search.webp': '/screenshots/search.webm',
  '/screenshots/recording.webp': '/screenshots/recording.webm',
  '/screenshots/performance.webp': '/screenshots/performance.webm',
  '/screenshots/folders.webp': '/docs/folder-project.webm',
  '/screenshots/remote.webp': '/screenshots/remote.webm',
  '/docs/board.webp': '/screenshots/board.webm',
  '/docs/tabs.webp': '/docs/tabs.webm',
  '/docs/search.webp': '/docs/search.webm',
  '/docs/tags.webp': '/docs/tags.webm',
  '/docs/context-menu.webp': '/docs/context-menu.webm',
  '/docs/file-menu.webp': '/docs/file-menu.webm',
  '/docs/folder-project.webp': '/docs/folder-project.webm',
  '/docs/record-editor.webp': '/screenshots/recording.webm',
  '/docs/theme-creator.webp': '/docs/theme-creator.webm',
  ...Object.fromEntries(
    THEMES.map(({ id }) => [`/screenshots/themes/${id}.webp`, `/screenshots/themes/${id}.webm`]),
  ),
}
