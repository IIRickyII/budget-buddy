import initSqlJs from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { createApp } from "../../server/app.ts";
import { Budget } from "../../server/budget.ts";
import type { Platform } from "../../server/platform.ts";
import { migrate } from "../../server/schema.ts";
import { checkBackup } from "./backup.ts";
import { SqlJsDatabase } from "./sqljs-db.ts";

// Budget Buddy's server, running inside the page (the GitHub Pages build). The
// web app sends its /api requests here instead of over the network. Where the
// database file comes from and goes to is the storage's business (the account
// sync in production).

export type LocalFetch = (request: Request) => Promise<Response>;

export interface BudgetStorage {
  /** The database file to open; undefined starts a new one. */
  initial: Uint8Array | undefined;
  /** Receives the whole file shortly after each change. */
  save(bytes: Uint8Array): void | Promise<void>;
  /** Lets the storage swap in a newer file (saved on another device). `replace` returns false, and changes nothing, while an edit made here is still waiting to be saved. */
  onReplace(replace: (bytes: Uint8Array) => boolean): void;
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

/**
 * One tab at a time owns the database: two tabs would each save their own copy
 * over the other's. Resolves once this tab holds the lock, calling onWaiting
 * first if another tab has it.
 */
export function holdTab(onWaiting: () => void): Promise<void> {
  if (!navigator.locks) return Promise.resolve();
  return new Promise((resolve) => {
    const hold = () => {
      resolve();
      return new Promise<never>(() => {}); // kept until the tab closes
    };
    void navigator.locks.request("budget-buddy", { ifAvailable: true }, (lock) => {
      if (lock) return hold();
      onWaiting();
      void navigator.locks.request("budget-buddy", hold);
      return undefined;
    });
  });
}

export async function startBrowserServer(options: { storage: BudgetStorage; platform: Platform }): Promise<LocalFetch> {
  const { storage, platform } = options;
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });

  const open = (bytes: Uint8Array | undefined) => {
    const raw = new SQL.Database(bytes);
    raw.run("PRAGMA foreign_keys = ON");
    return raw;
  };
  // Hand the whole file to the storage shortly after each change, and at once when the tab is hidden.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const db: SqlJsDatabase = new SqlJsDatabase(open(storage.initial), () => {
    clearTimeout(timer);
    timer = setTimeout(save, 250);
  });
  function save() {
    clearTimeout(timer);
    timer = undefined;
    const bytes = db.raw.export(); // reopens the database, which resets pragmas
    db.raw.run("PRAGMA foreign_keys = ON");
    return storage.save(bytes);
  }
  migrate(db);

  // A restored backup, or a newer file from another device: swap it in under the running app.
  let swaps = 0;
  const swapIn = (bytes: Uint8Array) => {
    clearTimeout(timer);
    timer = undefined;
    db.replace(open(bytes));
    migrate(db);
    swaps++;
  };
  // Another device's file never replaces an edit made here that hasn't been handed to sync yet: that edit is saved,
  // and its upload reports the conflict.
  storage.onReplace((bytes) => {
    if (timer !== undefined) return false;
    swapIn(bytes);
    return true;
  });

  const flush = () => {
    if (timer !== undefined) void save();
  };
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
  // Ask the browser not to clear this site's storage when space runs low.
  void navigator.storage?.persist?.();

  const budget = new Budget(db);
  const app = createApp(budget, platform);

  return async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/changes" && request.method === "GET") {
      // Count swaps too, so pages refetch after another device's version arrives.
      const { version } = (await (await app.fetch(request)).json()) as { version: string };
      return json({ version: `${swaps}:${version}` });
    }
    if (pathname === "/api/backup" && request.method === "GET") {
      if (timer !== undefined) await save();
      const bytes = db.raw.export();
      db.raw.run("PRAGMA foreign_keys = ON");
      return new Response(bytes.slice().buffer, {
        headers: { "Content-Type": "application/vnd.sqlite3", "Content-Disposition": `attachment; filename="budget-buddy-${budget.today()}.db"` },
      });
    }
    if (pathname === "/api/restore" && request.method === "POST") {
      const bytes = new Uint8Array(await request.arrayBuffer());
      const problem = checkBackup(SQL, bytes);
      if (problem) return json({ error: problem }, 400);
      swapIn(bytes);
      await save(); // the restored budget syncs to the account like any change
      return json({ ok: true });
    }
    return app.fetch(request);
  };
}
