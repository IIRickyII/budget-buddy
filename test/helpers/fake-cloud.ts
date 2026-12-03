import type { Sealed } from "../../src/web/cloud/crypto.ts";
import { AccountError, Conflict, KeyChanged, Offline, WrongPassword, type AuthBackend, type CloudUser, type LocalCache, type Profile, type RemoteStore } from "../../src/web/cloud/types.ts";

// An in-memory stand-in for Firebase: one "server" holding accounts, profiles
// and budgets, and any number of devices signed in to it. Tests of the real
// Firebase code run against the emulators instead (test/cloud-emulator.test.ts).

interface StoredUser {
  uid: string;
  email: string;
  password: string;
  displayName: string;
}

export class FakeServer {
  users = new Map<string, StoredUser>();
  profiles = new Map<string, Profile>();
  budgets = new Map<string, { version: number; sealed: Sealed }>();
  offline = false;
  /** Profile reads fail as if offline, the way Firestore reports a session that ended elsewhere. */
  readsFail = false;
  private nextUid = 1;

  readonly store: RemoteStore = {
    getProfile: async (uid) => {
      this.check();
      if (this.readsFail) throw new Error("Failed to get document because the client is offline.");
      return this.profiles.has(uid) ? structuredClone(this.profiles.get(uid)!) : null;
    },
    createProfile: async (uid, profile) => {
      this.check();
      this.profiles.set(uid, structuredClone(profile));
    },
    updateProfile: async (uid, keyId, patch) => {
      this.check();
      const current = this.profiles.get(uid);
      if (current?.keyId !== keyId) throw new KeyChanged();
      this.profiles.set(uid, { ...current, ...structuredClone(patch) });
    },
    readBudget: async (uid) => (this.check(), this.budgets.has(uid) ? structuredClone(this.budgets.get(uid)!) : null),
    budgetVersion: async (uid) => (this.check(), { version: this.budgets.get(uid)?.version ?? 0, keyId: this.profiles.get(uid)?.keyId ?? null }),
    writeBudget: async (uid, keyId, expected, sealed) => {
      this.check();
      if (this.profiles.get(uid)?.keyId !== keyId) throw new KeyChanged();
      const current = this.budgets.get(uid)?.version ?? 0;
      if (current !== expected) throw new Conflict(current);
      this.budgets.set(uid, { version: current + 1, sealed: structuredClone(sealed) });
      return current + 1;
    },
    deleteAll: async (uid) => {
      this.check();
      this.budgets.delete(uid);
      this.profiles.delete(uid);
    },
  };

  private check() {
    if (this.offline) throw new Error("Network unavailable.");
  }

  createUser(email: string, password: string): StoredUser {
    if ([...this.users.values()].some((u) => u.email === email)) throw new AccountError("An account with this email already exists. Sign in instead.");
    const user = { uid: `user${this.nextUid++}`, email, password, displayName: "" };
    this.users.set(user.uid, user);
    return user;
  }

  /** What following the emailed reset link does. */
  resetPassword(email: string, password: string) {
    const user = [...this.users.values()].find((u) => u.email === email);
    if (!user) throw new Error("no such user");
    user.password = password;
  }
}

export class FakeAuth implements AuthBackend {
  readonly server: FakeServer;
  current: CloudUser | null = null;
  private listeners = new Set<(user: CloudUser | null) => void>();

  constructor(server: FakeServer) {
    this.server = server;
  }

  private stored(): StoredUser {
    const user = this.current && this.server.users.get(this.current.uid);
    if (!user) throw new AccountError("You're signed out. Sign in again.");
    return user;
  }

  private use(user: StoredUser | null): CloudUser | null {
    this.current = user ? { uid: user.uid, email: user.email, displayName: user.displayName, emailVerified: false } : null;
    for (const listener of this.listeners) listener(this.current);
    return this.current;
  }

  onChange(listener: (user: CloudUser | null) => void) {
    this.listeners.add(listener);
    queueMicrotask(() => listener(this.current));
    return () => void this.listeners.delete(listener);
  }
  async signUp(email: string, password: string) {
    return this.use(this.server.createUser(email, password))!;
  }
  async signIn(email: string, password: string) {
    const user = [...this.server.users.values()].find((u) => u.email === email);
    if (!user || user.password !== password) throw new AccountError("That email and password don't match an account.");
    return this.use(user)!;
  }
  async signOut() {
    this.use(null);
  }
  async sendPasswordReset() {}
  async sendVerification() {}
  async reauthenticate(password: string) {
    if (this.stored().password !== password) throw new WrongPassword();
  }
  async changePassword(next: string) {
    this.stored().password = next;
  }
  async setDisplayName(name: string) {
    this.stored().displayName = name;
    if (this.current) this.current = { ...this.current, displayName: name };
  }
  async deleteUser() {
    this.server.users.delete(this.stored().uid);
    this.use(null);
  }
  async refresh() {
    if (this.server.offline) throw new Offline();
    this.stored(); // throws once the account is gone
    return this.current;
  }
}

export class MemoryCache implements LocalCache {
  readonly map = new Map<string, unknown>();
  async get<T>(key: string) {
    return this.map.get(key) as T | undefined;
  }
  async put(key: string, value: unknown) {
    this.map.set(key, value);
  }
  async delete(key: string) {
    this.map.delete(key);
  }
}
