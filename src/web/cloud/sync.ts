import { gunzip, gzip, purpose, seal, unseal, type Bytes } from "./crypto.ts";
import { Conflict, KeyChanged, type LocalCache, type RemoteStore } from "./types.ts";

// Keeps this device's copy of the budget and the account's copy in step.
// The copy on the device is what the app reads and writes; every change is
// uploaded (compressed, then encrypted) a moment later. Saves carry the version
// they started from, so two devices can never silently overwrite each other:
// the second one gets a conflict and the person chooses which version to keep.
// Saves also carry the id of the key they were encrypted with, so a device
// that missed a fresh start elsewhere can't write with a key nobody else has.

export type SyncState = "synced" | "saving" | "offline" | "conflict";

export interface SyncStatus {
  state: SyncState;
  /** When the account last matched this device. */
  at: number | null;
  detail?: string;
}

interface LocalCopy {
  bytes: Bytes;
  /** The account version this copy started from. */
  base: number;
  /** Changed here since `base`, not uploaded yet. */
  dirty: boolean;
  /** The account's key when the copy was made. A copy from before a fresh start belongs to a deleted budget. */
  keyId: string;
}

/** Answers false when the page holds an edit that hasn't reached `changed` yet. */
type Replace = (bytes: Bytes) => boolean | void;

const PUSH_DELAY = 1500;
const RETRY_DELAY = 30_000;

export class BudgetSync {
  readonly uid: string;
  readonly key: CryptoKey;
  readonly keyId: string;
  readonly store: RemoteStore;
  readonly cache: LocalCache;
  /** Called once the account's key is no longer this device's (see KeyChanged). Syncing has stopped by then. */
  readonly onKeyChanged: () => void;
  status: SyncStatus = { state: "synced", at: null };
  private local: LocalCopy | null = null;
  private theirs: { version: number; bytes: Bytes } | null = null;
  private replace: Replace | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pushing: Promise<void> | null = null;
  private stopped = false;
  private listeners = new Set<(status: SyncStatus) => void>();

  constructor(uid: string, key: { key: CryptoKey; keyId: string }, store: RemoteStore, cache: LocalCache, onKeyChanged: () => void) {
    this.uid = uid;
    this.key = key.key;
    this.keyId = key.keyId;
    this.store = store;
    this.cache = cache;
    this.onKeyChanged = onKeyChanged;
  }

  private keyChanged() {
    this.stop();
    this.onKeyChanged();
  }

  private get cacheKey() {
    return `budget:${this.uid}`;
  }

  subscribe(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private set(state: SyncState, detail?: string) {
    this.status = { state, at: state === "synced" ? Date.now() : this.status.at, detail };
    for (const listener of this.listeners) listener(this.status);
  }

  /** Called by the in-page server: swaps its database when a newer version arrives. */
  attach(replace: Replace): void {
    this.replace = replace;
  }

  private async keep(bytes: Bytes, base: number, dirty: boolean) {
    this.local = { bytes, base, dirty, keyId: this.keyId };
    await this.cache.put(this.cacheKey, this.local);
  }

  /** Binds each saved version to the key and the version number, so an older save can't be passed off as a newer one. */
  private aad(version: number) {
    return purpose(this.uid, "budget", `${this.keyId}:${version}`);
  }

  private async download(): Promise<{ version: number; bytes: Bytes } | null> {
    const found = await this.store.readBudget(this.uid);
    if (!found) return null;
    return { version: found.version, bytes: await gunzip(await unseal(this.key, found.sealed, this.aad(found.version))) };
  }

  /** The bytes to open, after settling this device's copy against the account's. Undefined for a brand-new budget. */
  async open(): Promise<Bytes | undefined> {
    const cached = (await this.cache.get<LocalCopy>(this.cacheKey)) ?? null;
    // A copy made under another key is from a budget deleted by a fresh start: never show or upload it.
    this.local = cached?.keyId === this.keyId ? cached : null;
    if (cached && !this.local) await this.cache.delete(this.cacheKey);
    let remote: { version: number; bytes: Bytes } | null;
    try {
      remote = await this.download();
    } catch (err) {
      // Offline: carry on with this device's copy and catch up later.
      this.set("offline", messageOf(err));
      this.schedule(RETRY_DELAY);
      return this.local?.bytes;
    }
    if (!remote) {
      if (this.local) await this.keep(this.local.bytes, 0, true);
      if (this.local?.dirty) this.schedule(0);
      this.set("synced");
      return this.local?.bytes;
    }
    if (!this.local || (!this.local.dirty && this.local.base !== remote.version)) {
      await this.keep(remote.bytes, remote.version, false);
      this.set("synced");
      return remote.bytes;
    }
    if (this.local.dirty && this.local.base !== remote.version) {
      this.theirs = remote;
      this.set("conflict");
      return this.local.bytes;
    }
    if (this.local.dirty) this.schedule(0);
    else this.set("synced");
    return this.local.bytes;
  }

  /** Called after every local save. */
  async changed(bytes: Bytes): Promise<void> {
    if (this.stopped) return; // signed out: nothing more is kept on the device
    await this.keep(bytes, this.local?.base ?? 0, true);
    if (this.status.state !== "conflict") this.schedule(PUSH_DELAY);
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    if (!this.stopped) this.timer = setTimeout(() => void this.push(), ms);
  }

  /** Uploads this device's changes, if any. */
  push(): Promise<void> {
    if (this.pushing) return this.pushing;
    const copy = this.local;
    if (!copy?.dirty || this.status.state === "conflict" || this.stopped) return Promise.resolve();
    clearTimeout(this.timer);
    this.set("saving");
    this.pushing = (async () => {
      try {
        const sealed = await seal(this.key, await gzip(copy.bytes), this.aad(copy.base + 1));
        const version = await this.store.writeBudget(this.uid, this.keyId, copy.base, sealed);
        // Changes made while uploading stay pending, now based on the new version.
        const newer = this.local !== copy;
        await this.keep(this.local!.bytes, version, newer);
        this.set("synced");
        if (newer) this.schedule(500);
      } catch (err) {
        if (err instanceof KeyChanged) {
          this.keyChanged();
        } else if (err instanceof Conflict) {
          this.theirs = await this.download().catch(() => null);
          this.set("conflict");
        } else {
          this.set("offline", messageOf(err));
          this.schedule(RETRY_DELAY);
        }
      } finally {
        this.pushing = null;
      }
    })();
    return this.pushing;
  }

  /** Fetches a newer version saved by another device, when this device has nothing pending. */
  async pull(): Promise<void> {
    if (this.stopped || this.pushing || this.status.state === "conflict") return;
    if (this.local?.dirty) return void this.push();
    try {
      const { version, keyId } = await this.store.budgetVersion(this.uid);
      if (keyId !== this.keyId) return this.keyChanged();
      if (version !== (this.local?.base ?? 0) && version > 0) {
        const remote = await this.download();
        // A local change landed while downloading, or is about to: its upload reports the conflict instead.
        if (!remote || this.local?.dirty || this.replace?.(remote.bytes) === false) return;
        await this.keep(remote.bytes, remote.version, false);
      }
      this.set("synced");
    } catch (err) {
      this.set("offline", messageOf(err));
    }
  }

  /** Settles a conflict: keep this device's version (and overwrite the account's) or take the account's. */
  async resolve(choice: "mine" | "theirs"): Promise<void> {
    const theirs = this.theirs ?? (await this.download());
    if (choice === "theirs") {
      if (theirs) {
        // An edit is being saved this moment: stay in conflict and let the person choose again once it has.
        if (this.replace?.(theirs.bytes) === false) {
          this.theirs = theirs;
          return;
        }
        await this.keep(theirs.bytes, theirs.version, false);
      }
      this.theirs = null;
      this.set("synced");
      return;
    }
    this.theirs = null;
    await this.keep(this.local?.bytes ?? new Uint8Array(), theirs?.version ?? 0, true);
    this.status = { ...this.status, state: "saving" };
    await this.push();
  }

  /** Uploads pending changes now; true when nothing is left to upload. */
  async flush(): Promise<boolean> {
    if (this.local?.dirty) await this.push();
    return !this.local?.dirty;
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : "The account couldn't be reached.";
}
