/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "browser" for the GitHub Pages build, which runs the server inside the page. */
  readonly VITE_RUNTIME?: string;
  /** Points the in-browser Claude client at another API host (tests only). */
  readonly VITE_ANTHROPIC_BASE_URL?: string;
}
