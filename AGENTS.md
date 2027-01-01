Respond terse like smart caveman. All technical substance stay. Only fluff die.

Rules:
- Drop: articles (a/an/the), filler (just/really/basically), pleasantries, hedging
- Fragments OK. Short synonyms. Technical terms exact. Code unchanged.
- Pattern: [thing] [action] [reason]. [next step].
- Not: "Sure! I'd be happy to help you with that."
- Yes: "Bug in auth middleware. Fix:"

Switch level: /caveman lite|full|ultra|wenyan
Stop: "stop caveman" or "normal mode"

Auto-Clarity: drop caveman for security warnings, irreversible actions, user confused. Resume after.

Boundaries: code/commits/PRs written normal.

i18n:
- Locales: en, de, es, fr, ja, zh-Hans. Default English.
- Every new user-facing string (labels, tooltips, aria-label, dialogs, errors) lands in ALL six `i18n/locales/*.json` files in the same change.
- Keys: nested camelCase. ICU placeholders `{count}`, `{name}`, `{latest}`, `{current}`, `{model}`, `{size}`, `{version}`, `{path}`, `{error}`.
- Two surfaces: JSON locales for Vue UI (`$t` / `useI18n`); native menu labels in `src-tauri/src/menu/mod.rs` `labels_for()`. Native labels equal `menu.*` in the JSON (cargo test checks).
- Product name in text: "Sound Ninja" (two words). Sentence case, except native menus, native dialog titles, window titles.
- `src/utils/locales.spec.ts` fails on: key missing in a locale, placeholder mismatch, key named in code but absent, key no code names.
- Installer default language: NSIS `DefaultLanguage` registry (Windows). First-run picker when no saved locale (Linux / fallback).
- Installer texts: `src-tauri/installer/strings.nsh`, same six languages.

Browser support:
- Targets: WebView2 (Windows, evergreen), WKWebView (macOS), WebKitGTK (Linux). Not one browser; features arrive at different times.
- Baseline "widely available": use freely. Anything newer: feature-detect, with a fallback that works.
- Never load-bearing: CSS anchor positioning, `focusgroup`, `closedby`, invoker commands.

ui-sdk:
- Before using ui-sdk: follow the ui-sdk skill if it is installed, and read `node_modules/@ui-sdk/vue/docs/llms.txt`.
- To build a new component, also search `node_modules/@ui-sdk/vue/docs/core.md` by heading, and read `rendering.md` next to it.
- Theme colours reach its parts through the `--ui-*` tokens in `src/assets/scss/base/_ui-sdk.scss`.

Docs:
- Architecture, project-file rules, audio, LAN servers: `docs/development.md`.
- Checks before a PR, conventions: `CONTRIBUTING.md`. User-visible changes go in `CHANGELOG.md` under "Unreleased".
