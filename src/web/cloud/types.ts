import type { Bytes, Sealed, WrappedKey } from "./crypto.ts";

export interface CloudUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}

/** Sign-in. Firebase Authentication in production, its emulator in local tests. */
export interface AuthBackend {
  /** Fires with the restored session at start, then on every sign-in and sign-out. */
  onChange(listener: (user: CloudUser | null) => void): () => void;
  signUp(email: string, password: string): Promise<CloudUser>;
  signIn(email: string, password: string): Promise<CloudUser>;
  signOut(): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  sendVerification(): Promise<void>;
  /** Proves the current password before a sensitive change; throws WrongPassword. */
  reauthenticate(password: string): Promise<void>;
  changePassword(next: string): Promise<void>;
  setDisplayName(name: string): Promise<void>;
  deleteUser(): Promise<void>;
  /** Re-reads the user (for example after they verify their email). Throws Offline without a network, AccountError once the session has ended. */
  refresh(): Promise<CloudUser | null>;
}

/** Where the newest encrypted budget is and how to check it. */
export interface BudgetManifest {
  version: number;
  chunks: number;
  iv: Bytes;
  size: number;
  sha256: Bytes;
}

/** One user's record in the backend. Only displayName and keyId are readable; the rest is ciphertext. */
export interface Profile {
  displayName: string;
  /** Changes when the data key is replaced (a fresh start), so other devices drop their old key. */
  keyId: string;
  passwordKey: WrappedKey;
  recoveryKey: WrappedKey;
  /** The user's Anthropic API key, encrypted with the data key. */
  apiKey: Sealed | null;
  budget: BudgetManifest | null;
}

/** The backend's storage. Cloud Firestore in production. */
export interface RemoteStore {
  getProfile(uid: string): Promise<Profile | null>;
  /** Creates or replaces the whole profile (sign-up, fresh start). */
  createProfile(uid: string, profile: Profile): Promise<void>;
  /** Changes the profile while it still belongs to `keyId`; throws KeyChanged once another device has replaced the key or removed the profile. */
  updateProfile(uid: string, keyId: string, patch: Partial<Pick<Profile, "displayName" | "passwordKey" | "recoveryKey" | "apiKey">>): Promise<void>;
  /** The encrypted budget, or null when the account has none yet. */
  readBudget(uid: string): Promise<{ version: number; sealed: Sealed } | null>;
  /** The newest version number (0 when there is none) and the profile's key id (null without a profile): a cheap check before downloading. */
  budgetVersion(uid: string): Promise<{ version: number; keyId: string | null }>;
  /**
   * Saves a new version encrypted with the key `keyId`, if the stored version is still expectedVersion. Throws KeyChanged
   * when the profile no longer has that key, else Conflict when another device saved first. Returns the new version.
   */
  writeBudget(uid: string, keyId: string, expectedVersion: number, sealed: Sealed): Promise<number>;
  /** Deletes the budget and the profile. */
  deleteAll(uid: string): Promise<void>;
}

/** This device's storage for the signed-in user's key and budget copy (IndexedDB in the browser). */
export interface LocalCache {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

/** A message meant for the person using the app. */
export class AccountError extends Error {}

/** The sign-in service couldn't be reached: the device is offline. */
export class Offline extends AccountError {
  constructor() {
    super("Couldn't reach the sign-in service. Check your connection and try again.");
  }
}

export class WrongPassword extends AccountError {
  constructor() {
    super("That password isn't right.");
  }
}

/** Another device started the budget afresh (a new key) or deleted the account: this device's key and copy belong to a budget that is gone. */
export class KeyChanged extends AccountError {
  constructor() {
    super("Your budget was reset or removed on another device. Unlock it again to continue.");
  }
}

/** Another device saved a newer version first. */
export class Conflict extends Error {
  readonly remoteVersion: number;
  constructor(remoteVersion: number) {
    super("The budget changed on another device.");
    this.remoteVersion = remoteVersion;
  }
}
