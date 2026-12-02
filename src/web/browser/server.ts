import initSqlJs from "sql.js";
import wasmUrl from "sql.js/dist/sql-wasm.wasm?url";
import { createApp } from "../../server/app.ts";
import { Budget } from "../../server/budget.ts";
import { migrate } from "../../server/schema.ts";
import { checkBackup } from "./backup.ts";
import { browserPlatform } from "./platform.ts";
import { SqlJsDatabase } from "./sqljs-db.ts";
import { loadFile, saveFile } from "./store.ts";

// Budget Buddy's server, running inside the page (the GitHub Pages build). The
// web app sends its /api requests here instead of over the network.

const FILE = "budget.db";
const LOCK = "budget-buddy";

export type LocalFetch = (request: Request) => Promise<Response>;

const json = (body: unknown, status = 200) => Response.json(body, { status });

/**
 * One tab at a time owns the database: two tabs would each save their own copy
 * over the other's. Resolves once this tab holds the lock, calling onWaiting
 * first if another tab has it.
 */
function holdTab(onWaiting: () => void): Promise<void> {
  if (!navigator.locks) return Promise.resolve();
  return new Promise((resolve) => {
    const hold = () => {
      resolve();
      return new Promise<never>(() => {}); // kept until the tab closes
    };
    void navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => {
      if (lock) return hold();
      onWaiting();
      void navigator.locks.request(LOCK, hold);
      return undefined;
    });
  });
}

export async function startBrowserServer(onWaiting: () => void): Promise<LocalFetch> {
  await holdTab(onWaiting);
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const raw = new SQL.Database((await loadFile(FILE)) ?? undefined);
  raw.run("PRAGMA foreign_keys = ON");

  // Save the whole file shortly after each change, and at once when the tab is hidden.
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = Promise.resolve();
  let replaced = false; // after a restore, this copy must never be saved again
  const save = () => {
    clearTimeout(timer);
    timer = undefined;
    if (replaced) return saving;
    const bytes = raw.export(); // reopens the database, which resets pragmas
    raw.run("PRAGMA foreign_keys = ON");
    saving = saving.then(() => saveFile(FILE, bytes));
    return saving;
  };
  const db = new SqlJsDatabase(raw, () => {
    clearTimeout(timer);
    timer = setTimeout(save, 250);
  });
  migrate(db);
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
  const app = createApp(budget, browserPlatform);

  return async (request) => {
    if (replaced) return json({ error: "A backup was just restored. Reload the page." }, 409);
    const { pathname } = new URL(request.url);
    if (pathname === "/api/backup" && request.method === "GET") {
      await save();
      const bytes = raw.export();
      raw.run("PRAGMA foreign_keys = ON");
      return new Response(bytes.slice().buffer, {
        headers: { "Content-Type": "application/vnd.sqlite3", "Content-Disposition": `attachment; filename="budget-buddy-${budget.today()}.db"` },
      });
    }
    if (pathname === "/api/restore" && request.method === "POST") {
      const bytes = new Uint8Array(await request.arrayBuffer());
      const problem = checkBackup(SQL, bytes);
      if (problem) return json({ error: problem }, 400);
      replaced = true;
      clearTimeout(timer);
      await saving;
      await saveFile(FILE, bytes);
      return json({ ok: true });
    }
    return app.fetch(request);
  };
}
