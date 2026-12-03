import { FirebaseError, initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
  type Auth,
  type Persistence,
  type User,
} from "firebase/auth";
import {
  Bytes as FirestoreBytes,
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  initializeFirestore,
  memoryLocalCache,
  runTransaction,
  setDoc,
  writeBatch,
  type DocumentData,
  type Firestore,
} from "firebase/firestore";
import { sha256, toBytes, type Bytes, type Sealed, type WrappedKey } from "./crypto.ts";
import { AccountError, Conflict, KeyChanged, Offline, WrongPassword, type AuthBackend, type BudgetManifest, type CloudUser, type Profile, type RemoteStore } from "./types.ts";

// Firebase Authentication and Cloud Firestore behind the AuthBackend and
// RemoteStore interfaces. Firestore layout:
//   users/{uid}                    the profile (wrapped keys, encrypted API key, budget manifest)
//   users/{uid}/chunks/{v}_{i}     the encrypted budget, version v, in parts of at most CHUNK bytes
// firestore.rules lets each signed-in user reach only their own documents.

export interface FirebaseSettings {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  /** The local emulators to use instead of Firebase (development and tests). */
  emulator?: { auth: string; firestoreHost: string; firestorePort: number };
}

/** Parts stay under Firestore's 1 MiB document limit; ten fit in one 10 MiB request. */
const CHUNK = 900_000;
const MAX_CHUNKS = 10;

/** `name` and `persistence` let tests run several signed-in "devices" in one Node process. */
export function connectFirebase(
  settings: FirebaseSettings,
  options: { name?: string; persistence?: Persistence[] } = {},
): { auth: AuthBackend; store: RemoteStore } {
  const config = { apiKey: settings.apiKey, authDomain: settings.authDomain, projectId: settings.projectId, appId: settings.appId };
  const app = options.name ? initializeApp(config, options.name) : initializeApp(config);
  const auth = initializeAuth(app, { persistence: options.persistence ?? [indexedDBLocalPersistence, browserLocalPersistence] });
  // Firestore keeps nothing on the device: the app manages its own local copy.
  const db = initializeFirestore(app, { localCache: memoryLocalCache() });
  if (settings.emulator) {
    connectAuthEmulator(auth, settings.emulator.auth, { disableWarnings: true });
    connectFirestoreEmulator(db, settings.emulator.firestoreHost, settings.emulator.firestorePort);
  }
  return { auth: authBackend(auth), store: firestoreStore(db) };
}

const MESSAGES: Record<string, string> = {
  "auth/invalid-credential": "That email and password don't match an account.",
  "auth/wrong-password": "That email and password don't match an account.",
  "auth/user-not-found": "That email and password don't match an account.",
  "auth/invalid-email": "That email address doesn't look right.",
  "auth/missing-password": "Enter your password.",
  "auth/email-already-in-use": "An account with this email already exists. Sign in instead.",
  "auth/weak-password": "Choose a longer password.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes, then try again.",
  "auth/network-request-failed": "Couldn't reach the sign-in service. Check your connection and try again.",
  "auth/requires-recent-login": "For your security, sign out and sign in again, then retry.",
  "auth/user-disabled": "This account has been turned off.",
  "auth/user-token-expired": "Your session ended. Sign in again.",
};

/** Firebase errors as messages a person can act on. */
async function friendly<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (err) {
    if (err instanceof FirebaseError && err.code === "auth/network-request-failed") throw new Offline();
    if (err instanceof FirebaseError) throw new AccountError(MESSAGES[err.code] ?? `Something went wrong with your account (${err.code}).`);
    throw err;
  }
}

function authBackend(auth: Auth): AuthBackend {
  const toUser = (u: User): CloudUser => ({ uid: u.uid, email: u.email ?? "", displayName: u.displayName ?? "", emailVerified: u.emailVerified });
  const me = (): User => {
    if (!auth.currentUser) throw new AccountError("You're signed out. Sign in again.");
    return auth.currentUser;
  };
  return {
    onChange: (listener) => onAuthStateChanged(auth, (u) => listener(u ? toUser(u) : null)),
    signUp: async (email, password) => toUser((await friendly(createUserWithEmailAndPassword(auth, email, password))).user),
    signIn: async (email, password) => toUser((await friendly(signInWithEmailAndPassword(auth, email, password))).user),
    signOut: () => signOut(auth),
    // The same answer whether or not an account uses the address, so the form can't be used to look accounts up.
    sendPasswordReset: (email) =>
      friendly(
        sendPasswordResetEmail(auth, email).catch((err: unknown) => {
          if (!(err instanceof FirebaseError && err.code === "auth/user-not-found")) throw err;
        }),
      ),
    sendVerification: () => friendly(sendEmailVerification(me())),
    reauthenticate: async (password) => {
      const user = me();
      try {
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email ?? "", password));
      } catch (err) {
        if (err instanceof FirebaseError && (err.code === "auth/invalid-credential" || err.code === "auth/wrong-password")) throw new WrongPassword();
        throw err instanceof FirebaseError ? new AccountError(MESSAGES[err.code] ?? err.code) : err;
      }
    },
    changePassword: (next) => friendly(updatePassword(me(), next)),
    setDisplayName: (name) => friendly(updateProfile(me(), { displayName: name })),
    deleteUser: () => friendly(deleteUser(me())),
    refresh: async () => {
      await friendly(me().reload());
      return auth.currentUser ? toUser(auth.currentUser) : null;
    },
  };
}

const put = (b: Uint8Array) => FirestoreBytes.fromUint8Array(b);
const take = (value: unknown): Bytes => {
  if (!(value instanceof FirestoreBytes)) throw new AccountError("Your saved account data is damaged.");
  return toBytes(value.toUint8Array());
};
const wrapped = (w: WrappedKey) => ({ salt: put(w.salt), iterations: w.iterations, iv: put(w.iv), data: put(w.data) });
const sealed = (s: Sealed) => ({ iv: put(s.iv), data: put(s.data) });
const readWrapped = (o: DocumentData): WrappedKey => ({ salt: take(o.salt), iterations: Number(o.iterations), iv: take(o.iv), data: take(o.data) });
const readManifest = (o: DocumentData): BudgetManifest => ({ version: Number(o.version), chunks: Number(o.chunks), iv: take(o.iv), size: Number(o.size), sha256: take(o.sha256) });

function firestoreStore(db: Firestore): RemoteStore {
  const user = (uid: string) => doc(db, "users", uid);
  const chunk = (uid: string, version: number, i: number) => doc(db, "users", uid, "chunks", `${version}_${i}`);

  async function readOnce(uid: string): Promise<{ version: number; sealed: Sealed } | null | "retry"> {
    const snap = await getDoc(user(uid));
    const manifest = snap.data()?.budget;
    if (!manifest) return null;
    const m = readManifest(manifest);
    const parts = await Promise.all(Array.from({ length: m.chunks }, (_, i) => getDoc(chunk(uid, m.version, i))));
    // A newer save replaced these parts while we read: start again.
    if (parts.some((p) => !p.exists())) return "retry";
    const pieces = parts.map((p) => take(p.data()?.data));
    if (pieces.reduce((n, b) => n + b.length, 0) !== m.size) return "retry";
    const data = new Uint8Array(m.size);
    let at = 0;
    for (const bytes of pieces) {
      data.set(bytes, at);
      at += bytes.length;
    }
    const digest = await sha256(data);
    if (digest.some((b, i) => b !== m.sha256[i])) return "retry";
    return { version: m.version, sealed: { iv: m.iv, data } };
  }

  return {
    async getProfile(uid) {
      const d = (await getDoc(user(uid))).data();
      if (!d) return null;
      return {
        displayName: String(d.displayName ?? ""),
        keyId: String(d.keyId ?? ""),
        passwordKey: readWrapped(d.passwordKey),
        recoveryKey: readWrapped(d.recoveryKey),
        apiKey: d.apiKey ? { iv: take(d.apiKey.iv), data: take(d.apiKey.data) } : null,
        budget: d.budget ? readManifest(d.budget) : null,
      };
    },
    async createProfile(uid, p) {
      await setDoc(user(uid), {
        displayName: p.displayName,
        keyId: p.keyId,
        passwordKey: wrapped(p.passwordKey),
        recoveryKey: wrapped(p.recoveryKey),
        apiKey: p.apiKey ? sealed(p.apiKey) : null,
        budget: null,
      });
    },
    async updateProfile(uid, keyId, patch) {
      const fields: DocumentData = {};
      if (patch.displayName !== undefined) fields.displayName = patch.displayName;
      if (patch.passwordKey) fields.passwordKey = wrapped(patch.passwordKey);
      if (patch.recoveryKey) fields.recoveryKey = wrapped(patch.recoveryKey);
      if (patch.apiKey !== undefined) fields.apiKey = patch.apiKey ? sealed(patch.apiKey) : null;
      await runTransaction(db, async (tx) => {
        if ((await tx.get(user(uid))).data()?.keyId !== keyId) throw new KeyChanged();
        tx.update(user(uid), fields);
      });
    },
    async readBudget(uid) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const found = await readOnce(uid);
        if (found !== "retry") return found;
      }
      throw new AccountError("Your budget changed while it was downloading. Try again.");
    },
    async budgetVersion(uid) {
      const d = (await getDoc(user(uid))).data();
      return { version: Number(d?.budget?.version ?? 0), keyId: d ? String(d.keyId) : null };
    },
    async writeBudget(uid, keyId, expectedVersion, s) {
      const parts: Uint8Array[] = [];
      for (let at = 0; at < s.data.length; at += CHUNK) parts.push(s.data.subarray(at, at + CHUNK));
      if (parts.length > MAX_CHUNKS) throw new AccountError("Your budget is too large to sync (over 9 MB). Start a new chat with Buddy to make it smaller.");
      const digest = await sha256(s.data);
      const result = await runTransaction(db, async (tx) => {
        const profile = (await tx.get(user(uid))).data();
        if (profile?.keyId !== keyId) throw new KeyChanged();
        const current = profile.budget;
        const currentVersion = Number(current?.version ?? 0);
        if (currentVersion !== expectedVersion) throw new Conflict(currentVersion);
        const version = currentVersion + 1;
        parts.forEach((part, i) => tx.set(chunk(uid, version, i), { data: put(part) }));
        tx.update(user(uid), { budget: { version, chunks: parts.length, iv: put(s.iv), size: s.data.length, sha256: put(digest) } });
        return { version, previous: current ? { version: currentVersion, chunks: Number(current.chunks) } : null };
      });
      // The old parts are no longer referenced; removing them is housekeeping, so a failure here is harmless.
      if (result.previous) {
        const batch = writeBatch(db);
        for (let i = 0; i < result.previous.chunks; i++) batch.delete(chunk(uid, result.previous.version, i));
        await batch.commit().catch(() => undefined);
      }
      return result.version;
    },
    async deleteAll(uid) {
      const parts = await getDocs(collection(db, "users", uid, "chunks"));
      const batch = writeBatch(db);
      parts.forEach((p) => batch.delete(p.ref));
      batch.delete(user(uid));
      await batch.commit();
    },
  };
}
