// ESLint flat config. `@nuxt/eslint` generates the base (Vue, TypeScript and
// Nuxt auto-import awareness) into .nuxt/ during `nuxt prepare`; this file only
// adds what is specific to this repo.
import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  {
    // The Rust crate, build output and the script injected into the web remote
    // are not part of the Nuxt app.
    ignores: ['src-tauri/**', 'dist/**', '.output/**'],
  },
  {
    rules: {
      // Component files are named after what they are (Tabs.vue, Player.vue).
      'vue/multi-word-component-names': 'off',
      // Tauri event payloads and SQLite rows are typed at their boundaries;
      // inside those helpers `any` is a deliberate escape hatch. Warn, so new
      // uses stay visible without failing the build.
      '@typescript-eslint/no-explicit-any': 'warn',
      // Lookup tables here are plain (often reactive) records, where
      // `delete record[key]` is the way to drop an entry.
      '@typescript-eslint/no-dynamic-delete': 'off',
    },
  },
  {
    files: ['**/*.vue'],
    rules: {
      // Components whose script is plain JavaScript are not seen by the type
      // checker, so a name that no longer exists there (after a rename or a
      // removed helper) would only fail when that line runs. The generated
      // base config knows the auto-imports, so this reports real gaps only.
      'no-undef': 'error',
    },
  },
  {
    files: ['**/*.spec.ts'],
    rules: {
      // `vi.mock(...)` has to be written above the import it replaces.
      'import/first': 'off',
      // Stand-ins for library classes are empty on purpose.
      '@typescript-eslint/no-extraneous-class': 'off',
    },
  },
)
