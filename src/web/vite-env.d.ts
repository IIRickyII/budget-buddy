/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "browser" for the GitHub Pages build, which runs the server inside the page. */
  readonly VITE_RUNTIME?: string;
  /** Firebase web app settings (public identifiers; access is enforced by firestore.rules). */
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  /** "1" talks to the local Firebase emulators instead (development and tests). */
  readonly VITE_FIREBASE_EMULATOR?: string;
  /** Points the in-browser Claude client at another API host (tests only). */
  readonly VITE_ANTHROPIC_BASE_URL?: string;
}
