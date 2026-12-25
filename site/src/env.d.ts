// Settings vite.config.ts writes into the site when it builds.
interface ImportMetaEnv {
  /** Where the background map file is: BACKGROUND_MAP_URL, or the dev server's copy. */
  readonly BACKGROUND_MAP_URL: string
}
