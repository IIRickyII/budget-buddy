// The browser's own database (IndexedDB) holding the SQLite file's bytes.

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

export async function saveFile(name: string, bytes: Uint8Array): Promise<void> {
  await inStore("readwrite", (s) => s.put(bytes, name));
}
