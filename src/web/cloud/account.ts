import {
  decodeText,
  encodeText,
  importDataKey,
  MIN_PASSWORD_LENGTH,
  newDataKey,
  newRecoveryCode,
  normalizeRecoveryCode,
  PASSWORD_ITERATIONS,
  purpose,
  randomBytes,
  RECOVERY_ITERATIONS,
  seal,
  unseal,
  unwrapDataKey,
  wrapDataKey,
  WrongSecret,
  type Bytes,
} from "./crypto.ts";
import { BudgetSync } from "./sync.ts";
import { AccountError, KeyChanged, Offline, type AuthBackend, type CloudUser, type LocalCache, type Profile, type RemoteStore } from "./types.ts";

// The signed-in person's account: who they are, the key that unlocks their
// budget on this device, their encrypted API key, and the budget's sync.
// The UI renders `phase` and calls the methods; every method throws an
// AccountError whose message can be shown as is.

export type Phase =
  | { kind: "loading" }
  | { kind: "signed-out" }
  /** Signed in, but this device doesn't hold the key yet: ask for the password. */
  | { kind: "needs-unlock"; email: string }
  /**
   * The password no longer unlocks the budget (it was reset by email): ask for the recovery code. `weakPassword`: the
   * reset page accepted a password shorter than the app allows, so the person chooses a stronger one first.
   */
  | { kind: "needs-recovery"; email: string; weakPassword: boolean }
  /** A new recovery code to show once and have the person save. */
  | { kind: "recovery-code"; code: string; reason: "new-account" | "new-code" | "fresh-start" }
  /** This browser holds a budget from before accounts; ask whether to bring it in. */
  | { kind: "offer-import"; email: string }
  | { kind: "ready"; user: CloudUser };

export class UnsyncedChanges extends AccountError {
  constructor() {
    super("Some changes haven't reached your account yet (you may be offline). Signing out now would lose them.");
  }
}

interface DeviceKey {
  key: CryptoKey;
  keyId: string;
}

export interface LegacyBudget {
  load(): Promise<Uint8Array | undefined>;
  remove(): Promise<void>;
}

export function checkNewPassword(password: string, email = ""): void {
  if (password.length < MIN_PASSWORD_LENGTH) throw new AccountError(`Use at least ${MIN_PASSWORD_LENGTH} characters. A few unrelated words make a strong, memorable password.`);
  if (email && password.toLowerCase().includes(email.split("@")[0].toLowerCase()) && email.split("@")[0].length >= 4) {
    throw new AccountError("Don't use your email address in your password.");
  }
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export class AccountService {
  phase: Phase = { kind: "loading" };
  user: CloudUser | null = null;
  sync: BudgetSync | null = null;
  readonly auth: AuthBackend;
  readonly store: RemoteStore;
  readonly cache: LocalCache;
  readonly legacy: LegacyBudget;
  /** Null while the budget was opened offline with this device's key: fetched once back online (see reconnect). */
  private profile: Profile | null = null;
  private dataKey: CryptoKey | null = null;
  private keyId: string | null = null;
  private apiKey: string | null = null;
  /** Held only between a sign-in whose password no longer unlocks the budget and the recovery that follows. */
  private pendingPassword: string | null = null;
  private importChecked = false;
  private busy = 0;
  private listeners = new Set<() => void>();

  constructor(deps: { auth: AuthBackend; store: RemoteStore; cache: LocalCache; legacy: LegacyBudget }) {
    this.auth = deps.auth;
    this.store = deps.store;
    this.cache = deps.cache;
    this.legacy = deps.legacy;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private set(phase: Phase) {
    this.phase = phase;
    for (const listener of this.listeners) listener();
  }

  /** Begins listening for the saved session (and for sign-outs from elsewhere, such as a password change on another device). */
  start(): () => void {
    return this.auth.onChange((user) => {
      if (this.busy) return; // an explicit sign-in or sign-up is settling the phase itself
      void this.restore(user).catch((err) => {
        console.error(err);
        this.set({ kind: "needs-unlock", email: user?.email ?? "" });
      });
    });
  }

  private async restore(user: CloudUser | null) {
    if (!user) return this.sessionEnded();
    await this.useUser(user);
    const device = await this.cache.get<DeviceKey>(`key:${user.uid}`);
    let profile: Profile | null;
    try {
      profile = await this.store.getProfile(user.uid);
    } catch (err) {
      if (!device) throw err;
      // Firestore reports a session that ended elsewhere (the account deleted or disabled) as being offline too, so
      // ask the sign-in service. A dead session signs out here, which also clears this device's copy.
      try {
        await this.auth.refresh();
      } catch (authErr) {
        if (!(authErr instanceof Offline)) return this.auth.signOut();
      }
      // Offline: open this device's copy with the key it holds. The key is checked against the account once back online.
      this.dataKey = device.key;
      this.keyId = device.keyId;
      this.profile = null;
      return this.afterUnlock();
    }
    if (profile && device && device.keyId === profile.keyId) {
      await this.useKey(device.key, profile, false);
      return this.afterUnlock();
    }
    // A key from before a fresh start on another device can't read the new budget.
    if (device) await this.forgetDevice(user.uid);
    this.set({ kind: "needs-unlock", email: user.email });
  }

  private async useUser(user: CloudUser) {
    this.user = user;
    await this.cache.put("session", user.uid);
  }

  /**
   * The session ended without this app signing out: a password change or reset on another device, or the account
   * deleted there. Remove what this device holds for it, except changes that haven't reached the account yet (they
   * upload after the next sign-in).
   */
  private async sessionEnded() {
    const uid = await this.cache.get<string>("session");
    if (uid) {
      const copy = await this.cache.get<{ dirty?: boolean }>(`budget:${uid}`);
      if (copy?.dirty) await this.cache.delete("session");
      else await this.forgetDevice(uid);
    }
    this.clearMemory();
    this.set({ kind: "signed-out" });
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.busy++;
    try {
      await work();
    } finally {
      this.busy--;
    }
  }

  private me(): CloudUser {
    if (!this.user) throw new AccountError("You're signed out. Sign in again.");
    return this.user;
  }

  signUp(input: { displayName: string; email: string; password: string }): Promise<void> {
    return this.run(async () => {
      const displayName = input.displayName.trim().slice(0, 60);
      checkNewPassword(input.password, input.email);
      const user = await this.auth.signUp(input.email.trim(), input.password);
      if (displayName) await this.auth.setDisplayName(displayName);
      await this.useUser({ ...user, displayName });
      await this.createKeys(input.password, "new-account");
      void this.auth.sendVerification().catch(() => undefined);
    });
  }

  signIn(email: string, password: string): Promise<void> {
    return this.run(async () => {
      await this.useUser(await this.auth.signIn(email.trim(), password));
      await this.openWithPassword(password);
    });
  }

  /** For a restored session on a device that doesn't hold the key. */
  unlock(password: string): Promise<void> {
    return this.run(async () => {
      this.me();
      await this.auth.reauthenticate(password);
      await this.openWithPassword(password);
    });
  }

  private async openWithPassword(password: string) {
    const user = this.me();
    const profile = await this.store.getProfile(user.uid);
    // Signed up, but the profile was never written (the tab closed mid-way): finish now.
    if (!profile) return this.createKeys(password, "new-account");
    try {
      const raw = await unwrapDataKey(profile.passwordKey, password, purpose(user.uid, "data-key"));
      await this.useKey(await importDataKey(raw), profile, true);
      await this.afterUnlock();
    } catch (err) {
      if (!(err instanceof WrongSecret)) throw err;
      // The sign-in service accepted this password, but it doesn't unlock the budget: it was reset by email.
      this.pendingPassword = password;
      this.profile = profile;
      this.set({ kind: "needs-recovery", email: user.email, weakPassword: !strong(password, user.email) });
    }
  }

  recover(code: string): Promise<void> {
    return this.run(async () => {
      const normalized = normalizeRecoveryCode(code);
      if (!normalized) throw new AccountError("A recovery code has 25 letters and numbers, like ABCDE-12345-FGHJK-67890-MNPQR.");
      const profile = this.recovering();
      let raw: Bytes;
      try {
        raw = await unwrapDataKey(profile.recoveryKey, normalized, purpose(this.me().uid, "data-key"));
      } catch (err) {
        if (err instanceof WrongSecret) throw new AccountError("That recovery code doesn't match this account.");
        throw err;
      }
      await this.finishRecovery(profile, raw);
    });
  }

  /** After a password change whose last step didn't reach the account, the previous password still opens the budget. */
  recoverWithPreviousPassword(previous: string): Promise<void> {
    return this.run(async () => {
      const profile = this.recovering();
      let raw: Bytes;
      try {
        raw = await unwrapDataKey(profile.passwordKey, previous, purpose(this.me().uid, "data-key"));
      } catch (err) {
        if (err instanceof WrongSecret) throw new AccountError("That password doesn't open your budget either.");
        throw err;
      }
      await this.finishRecovery(profile, raw);
    });
  }

  /** The reset page accepted a short password: replace it before the budget's key is wrapped with it. */
  replaceResetPassword(next: string): Promise<void> {
    return this.run(async () => {
      const user = this.me();
      if (!this.profile || !this.pendingPassword) throw new AccountError("Sign in again, then try once more.");
      checkNewPassword(next, user.email);
      await this.auth.changePassword(next);
      this.pendingPassword = next;
      this.set({ kind: "needs-recovery", email: user.email, weakPassword: false });
    });
  }

  private recovering(): Profile {
    if (!this.profile || !this.pendingPassword) throw new AccountError("Sign in again, then try once more.");
    if (!strong(this.pendingPassword, this.me().email)) throw new AccountError("Choose a new password first.");
    return this.profile;
  }

  /** Wraps the recovered data key with the current password, so that password opens the budget from now on. */
  private async finishRecovery(profile: Profile, raw: Bytes) {
    const user = this.me();
    const passwordKey = await wrapDataKey(raw, this.pendingPassword!, PASSWORD_ITERATIONS, purpose(user.uid, "data-key"));
    await this.updateProfile({ passwordKey });
    this.pendingPassword = null;
    await this.useKey(await importDataKey(raw), { ...profile, passwordKey }, true);
    await this.afterUnlock();
  }

  /** Without the recovery code the old budget can't be read: delete it and begin again under the current password. */
  startFresh(): Promise<void> {
    return this.run(async () => {
      const user = this.me();
      if (!this.pendingPassword) throw new AccountError("Sign in again first.");
      if (!strong(this.pendingPassword, user.email)) throw new AccountError("Choose a new password first.");
      await this.store.deleteAll(user.uid);
      await this.forgetDevice(user.uid);
      await this.createKeys(this.pendingPassword, "fresh-start");
      this.pendingPassword = null;
    });
  }

  private async createKeys(password: string, reason: "new-account" | "fresh-start") {
    const user = this.me();
    const raw = newDataKey();
    const code = newRecoveryCode();
    const aad = purpose(user.uid, "data-key");
    const profile: Profile = {
      displayName: user.displayName,
      keyId: hex(randomBytes(16)),
      passwordKey: await wrapDataKey(raw, password, PASSWORD_ITERATIONS, aad),
      recoveryKey: await wrapDataKey(raw, normalizeRecoveryCode(code), RECOVERY_ITERATIONS, aad),
      apiKey: null,
      budget: null,
    };
    await this.store.createProfile(user.uid, profile);
    await this.useKey(await importDataKey(raw), profile, true);
    this.set({ kind: "recovery-code", code, reason });
  }

  /** After the person confirms they saved the recovery code. */
  confirmRecoveryCode(): Promise<void> {
    return this.run(() => this.afterUnlock());
  }

  private async useKey(key: CryptoKey, profile: Profile, remember: boolean) {
    const user = this.me();
    this.dataKey = key;
    this.keyId = profile.keyId;
    this.profile = profile;
    this.apiKey = null;
    if (profile.apiKey) {
      try {
        this.apiKey = decodeText(await unseal(key, profile.apiKey, purpose(user.uid, "api-key")));
      } catch (err) {
        if (!(err instanceof WrongSecret)) throw err; // unreadable: treat as no key; the person can add it again
      }
    }
    if (remember) await this.cache.put(`key:${user.uid}`, { key, keyId: profile.keyId } satisfies DeviceKey);
  }

  private async afterUnlock() {
    const user = this.me();
    // (Not while opened offline: it needs the account. The next start asks.)
    if (!this.importChecked && this.profile) {
      this.importChecked = true;
      const old = await this.legacy.load();
      if (old && !(await this.cache.get(`budget:${user.uid}`)) && (await this.store.budgetVersion(user.uid)).version === 0) {
        this.set({ kind: "offer-import", email: user.email });
        return;
      }
    }
    this.sync = new BudgetSync(user.uid, { key: this.dataKey!, keyId: this.keyId! }, this.store, this.cache, () => void this.lostKey());
    this.set({ kind: "ready", user });
  }

  /** Writes to the profile, unless another device has since replaced the key; then this device's key and copy are dropped. */
  private async updateProfile(patch: Parameters<RemoteStore["updateProfile"]>[2]) {
    const user = this.me();
    const profile = await this.currentProfile();
    try {
      await this.store.updateProfile(user.uid, profile.keyId, patch);
    } catch (err) {
      if (err instanceof KeyChanged) await this.lostKey();
      throw err;
    }
  }

  /** The profile, fetched first if the budget was opened offline. */
  private async currentProfile(): Promise<Profile> {
    if (!this.profile) await this.reconnect();
    if (!this.profile) throw new AccountError("You're offline. Try again once you're back online.");
    return this.profile;
  }

  /**
   * After opening offline: fetch the profile, check that the account still uses this device's key, and decrypt the API
   * key. Does nothing once the profile is loaded. Called when the network returns.
   */
  async reconnect(): Promise<void> {
    if (this.profile || this.phase.kind !== "ready" || !this.dataKey) return;
    const profile = await this.store.getProfile(this.me().uid);
    if (!profile || profile.keyId !== this.keyId) return this.lostKey();
    await this.useKey(this.dataKey, profile, false);
  }

  /** The account's key is no longer this device's: drop the key and the copy, and ask for the password again. */
  private async lostKey() {
    const user = this.me();
    this.sync?.stop();
    this.sync = null;
    this.profile = null;
    this.dataKey = null;
    this.keyId = null;
    this.apiKey = null;
    await this.forgetDevice(user.uid);
    this.set({ kind: "needs-unlock", email: user.email });
  }

  /** Bring this browser's budget from before accounts into the account, or start empty. Either way the old copy is removed. */
  answerImport(bringIt: boolean): Promise<void> {
    return this.run(async () => {
      const user = this.me();
      if (bringIt) {
        const bytes = await this.legacy.load();
        if (bytes) await this.cache.put(`budget:${user.uid}`, { bytes, base: 0, dirty: true, keyId: this.keyId });
      }
      await this.legacy.remove();
      await this.afterUnlock();
    });
  }

  // ------------------------------------------------------------ the API key

  getApiKey(): string | null {
    return this.apiKey;
  }

  async setApiKey(key: string): Promise<void> {
    const user = this.me();
    if (!this.dataKey) throw new AccountError("Unlock your budget first.");
    const sealed = await seal(this.dataKey, encodeText(key), purpose(user.uid, "api-key"));
    await this.updateProfile({ apiKey: sealed });
    this.apiKey = key;
  }

  async clearApiKey(): Promise<void> {
    await this.updateProfile({ apiKey: null });
    this.apiKey = null;
  }

  // ---------------------------------------------------------------- profile

  async updateDisplayName(name: string): Promise<void> {
    const user = this.me();
    const clean = name.trim().replace(/\s+/g, " ").slice(0, 60);
    await this.auth.setDisplayName(clean);
    await this.updateProfile({ displayName: clean });
    this.user = { ...user, displayName: clean };
    if (this.phase.kind === "ready") this.set({ kind: "ready", user: this.user });
  }

  async sendVerification(): Promise<void> {
    await this.auth.sendVerification();
  }

  /** Re-reads the user, e.g. to see that their email is now verified. */
  async refreshUser(): Promise<void> {
    const fresh = await this.auth.refresh();
    if (fresh) {
      this.user = { ...fresh, displayName: this.user?.displayName || fresh.displayName };
      if (this.phase.kind === "ready") this.set({ kind: "ready", user: this.user });
    }
  }

  sendPasswordReset(email: string): Promise<void> {
    return this.auth.sendPasswordReset(email.trim());
  }

  /** Same data key, re-wrapped under the new password: the budget never needs re-encrypting. */
  async changePassword(current: string, next: string): Promise<void> {
    const user = this.me();
    if (next === current) throw new AccountError("Choose a password you haven't used here before.");
    checkNewPassword(next, user.email);
    const profile = await this.currentProfile();
    await this.auth.reauthenticate(current);
    const aad = purpose(user.uid, "data-key");
    const raw = await unwrapDataKey(profile.passwordKey, current, aad);
    const passwordKey = await wrapDataKey(raw, next, PASSWORD_ITERATIONS, aad);
    await this.auth.changePassword(next);
    await this.updateProfile({ passwordKey });
    this.profile = { ...this.profile!, passwordKey };
  }

  /** Replaces the recovery code; the old one stops working. */
  newRecoveryCode(password: string): Promise<void> {
    return this.run(async () => {
      const user = this.me();
      const profile = await this.currentProfile();
      await this.auth.reauthenticate(password);
      const aad = purpose(user.uid, "data-key");
      const raw = await unwrapDataKey(profile.passwordKey, password, aad);
      const code = newRecoveryCode();
      const recoveryKey = await wrapDataKey(raw, normalizeRecoveryCode(code), RECOVERY_ITERATIONS, aad);
      await this.updateProfile({ recoveryKey });
      this.profile = { ...this.profile!, recoveryKey };
      this.set({ kind: "recovery-code", code, reason: "new-code" });
    });
  }

  /** Back to the app after a new recovery code was shown from Settings. */
  backToApp(): void {
    if (this.user && this.sync) this.set({ kind: "ready", user: this.user });
  }

  /** Signing out removes the budget and key from this device. Refuses (UnsyncedChanges) while changes are still waiting to upload, unless forced. */
  async signOut(options: { force?: boolean } = {}): Promise<void> {
    const user = this.me();
    const unsynced = this.sync ? !(await this.sync.flush()) : Boolean((await this.cache.get<{ dirty?: boolean }>(`budget:${user.uid}`))?.dirty);
    if (unsynced && !options.force) throw new UnsyncedChanges();
    this.sync?.stop();
    await this.forgetDevice(user.uid);
    await this.auth.signOut();
  }

  async deleteAccount(password: string): Promise<void> {
    const user = this.me();
    await this.auth.reauthenticate(password);
    this.sync?.stop();
    await this.store.deleteAll(user.uid);
    await this.forgetDevice(user.uid);
    await this.auth.deleteUser();
  }

  private async forgetDevice(uid: string) {
    await this.cache.delete(`key:${uid}`);
    await this.cache.delete(`budget:${uid}`);
    await this.cache.delete("session");
  }

  private clearMemory() {
    this.sync?.stop();
    this.sync = null;
    this.user = null;
    this.profile = null;
    this.dataKey = null;
    this.keyId = null;
    this.apiKey = null;
    this.pendingPassword = null;
  }
}

function strong(password: string, email: string): boolean {
  try {
    checkNewPassword(password, email);
    return true;
  } catch {
    return false;
  }
}
