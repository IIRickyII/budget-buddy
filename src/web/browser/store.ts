// The browser's own database (IndexedDB): this device's copy of the signed-in
// user's budget and key, and the budget saved before accounts existed.

import type { LegacyBudget } from "../cloud/account.ts";
import type { LocalCache } from "../cloud/types.ts";

const STORE = "files";
let opened: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("budget-buddy", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opened;
}

async function inStore<T>(mode: IDBTransactionMode, use: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = use(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("The browser could not save your budget."));
  });
}

export const loadFile = (name: string) => inStore<Uint8Array | undefined>("readonly", (s) => s.get(name));


export const deviceCache: LocalCache = {
  get: <T>(key: string) => inStore<T | undefined>("readonly", (s) => s.get(key) as IDBRequest<T | undefined>),
  put: async (key, value) => {
    await inStore("readwrite", (s) => s.put(value, key));
  },
  delete: async (key) => {
    await inStore("readwrite", (s) => s.delete(key));
  },
};

/** The budget this browser kept before accounts existed (stored under "budget.db"). */
export const legacyBudget: LegacyBudget = {
  load: () => loadFile("budget.db"),
  remove: () => deviceCache.delete("budget.db"),
};
