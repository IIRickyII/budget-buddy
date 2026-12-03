import { createContext, useContext, useSyncExternalStore } from "react";
import { setTransport } from "../api.ts";
import { cloudPlatform } from "../browser/platform.ts";
import { startBrowserServer } from "../browser/server.ts";
import { deviceCache, legacyBudget } from "../browser/store.ts";
import { AccountService, type Phase } from "./account.ts";
import { toBytes } from "./crypto.ts";
import { connectFirebase, type FirebaseSettings } from "./firebase.ts";
import type { SyncStatus } from "./sync.ts";

// Wiring for the GitHub Pages build: the Firebase settings baked in at build
// time, the account service, and starting the in-page server for a signed-in
// person's budget.

/** From the build's VITE_FIREBASE_* settings; the local emulators with VITE_FIREBASE_EMULATOR=1; null when neither is set. */
export function firebaseSettings(): FirebaseSettings | null {
  const env = import.meta.env;
  if (env.VITE_FIREBASE_EMULATOR === "1") {
    return {
      apiKey: "demo-api-key",
      authDomain: "127.0.0.1",
      projectId: env.VITE_FIREBASE_PROJECT_ID || "demo-budget-buddy",
      appId: "demo",
      emulator: { auth: "http://127.0.0.1:9099", firestoreHost: "127.0.0.1", firestorePort: 8080 },
    };
  }
  if (!env.VITE_FIREBASE_API_KEY || !env.VITE_FIREBASE_PROJECT_ID) return null;
  return {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || `${env.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com`,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    appId: env.VITE_FIREBASE_APP_ID ?? "",
  };
}

export function createAccount(settings: FirebaseSettings): AccountService {
  // The version before accounts kept the API key here in plain text. Accounts keep it encrypted; this copy goes.
  localStorage.removeItem("budget-buddy.anthropic-api-key");
  const { auth, store } = connectFirebase(settings);
  return new AccountService({ auth, store, cache: deviceCache, legacy: legacyBudget });
}

/** Opens the unlocked person's budget in the in-page server and points the web app at it. Call once, when the phase is "ready". */
export async function startCloudApp(account: AccountService): Promise<void> {
  const sync = account.sync;
  if (!sync) throw new Error("The account isn't unlocked.");
  const initial = await sync.open();
  setTransport(
    await startBrowserServer({
      storage: {
        initial,
        save: (bytes) => sync.changed(toBytes(bytes)),
        onReplace: (replace) => sync.attach(replace),
      },
      platform: cloudPlatform(account),
    }),
  );
  // Catch up with other devices when the tab comes back, every two minutes while it is open, and when the network
  // returns. A budget opened offline also checks its key against the account then.
  const pull = () => {
    if (document.visibilityState !== "visible") return;
    void account.reconnect().catch(() => undefined);
    void sync.pull();
  };
  document.addEventListener("visibilitychange", pull);
  setInterval(pull, 120_000);
  addEventListener("online", () => {
    void account.reconnect().catch(() => undefined);
    void sync.push();
  });
}

export const AccountContext = createContext<AccountService | null>(null);

/** The account, inside the signed-in app (null in the local version, which has no accounts). */
export function useAccount(): AccountService | null {
  return useContext(AccountContext);
}

export function usePhase(account: AccountService): Phase {
  return useSyncExternalStore(
    (onChange) => account.subscribe(onChange),
    () => account.phase,
  );
}

const offline: SyncStatus = { state: "synced", at: null };

export function useSyncStatus(account: AccountService | null): SyncStatus {
  const sync = account?.sync ?? null;
  return useSyncExternalStore(
    (onChange) => (sync ? sync.subscribe(onChange) : () => undefined),
    () => sync?.status ?? offline,
  );
}
