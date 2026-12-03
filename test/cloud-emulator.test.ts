import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes as nodeRandomBytes } from "node:crypto";
import { deleteApp, getApps, initializeApp } from "firebase/app";
import { confirmPasswordReset, connectAuthEmulator, createUserWithEmailAndPassword, initializeAuth, inMemoryPersistence } from "firebase/auth";
import { Bytes, connectFirestoreEmulator, deleteDoc, doc, getDoc, initializeFirestore, memoryLocalCache, setDoc, updateDoc, writeBatch, type Firestore } from "firebase/firestore";
import { AccountService, type Phase } from "../src/web/cloud/account.ts";
import { connectFirebase, type FirebaseSettings } from "../src/web/cloud/firebase.ts";
import { WrongPassword } from "../src/web/cloud/types.ts";
import { MemoryCache } from "./helpers/fake-cloud.ts";

// The real Firebase code and firestore.rules, against the Firebase emulators.
// Run with `npm run test:cloud`, which starts the emulators (firebase.test.json)
// and sets FIREBASE_AUTH_EMULATOR_HOST and FIRESTORE_EMULATOR_HOST. Plain
// `npm test` skips this file.

const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const FIRESTORE = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !AUTH || !FIRESTORE ? "needs the Firebase emulators: run npm run test:cloud" : false;
const PROJECT = process.env.GCLOUD_PROJECT ?? "demo-budget-buddy";
const PASSWORD = "correct horse battery staple";
const [firestoreHost, firestorePort] = (FIRESTORE ?? "127.0.0.1:8080").split(":");
const settings: FirebaseSettings = {
  apiKey: "demo-api-key",
  authDomain: "127.0.0.1",
  projectId: PROJECT,
  appId: "demo",
  emulator: { auth: `http://${AUTH}`, firestoreHost, firestorePort: Number(firestorePort) },
};

let count = 0;
const email = () => `person${++count}-${Date.now()}@example.com`;

after(async () => {
  await Promise.all(getApps().map((app) => deleteApp(app)));
});

/** A device running the app: the real Firebase code with its own session. */
function device() {
  const { auth, store } = connectFirebase(settings, { name: `device-${++count}`, persistence: [inMemoryPersistence] });
  const cache = new MemoryCache();
  const account = new AccountService({ auth, store, cache, legacy: { load: async () => undefined, remove: async () => {} } });
  account.start();
  return { account, cache };
}

/** A bare Firebase client, for writing whatever a modified app might send. */
async function rawClient(signUpAs?: string): Promise<{ db: Firestore; uid: string; auth: ReturnType<typeof initializeAuth> }> {
  const app = initializeApp({ apiKey: "demo-api-key", projectId: PROJECT }, `raw-${++count}`);
  const auth = initializeAuth(app, { persistence: inMemoryPersistence });
  connectAuthEmulator(auth, `http://${AUTH}`, { disableWarnings: true });
  const db = initializeFirestore(app, { localCache: memoryLocalCache() });
  connectFirestoreEmulator(db, firestoreHost, Number(firestorePort));
  const uid = signUpAs ? (await createUserWithEmailAndPassword(auth, signUpAs, PASSWORD)).user.uid : "";
  return { db, uid, auth };
}

async function phase(account: AccountService, kind: Phase["kind"]) {
  for (let i = 0; i < 400 && account.phase.kind !== kind; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(account.phase.kind, kind);
  return account.phase;
}

async function signedUp(address = email()) {
  const d = device();
  await phase(d.account, "signed-out");
  await d.account.signUp({ displayName: "Asha", email: address, password: PASSWORD });
  const shown = await phase(d.account, "recovery-code");
  await d.account.confirmRecoveryCode();
  await phase(d.account, "ready");
  return { ...d, email: address, uid: d.account.user!.uid, code: (shown as Extract<Phase, { kind: "recovery-code" }>).code };
}

async function signedIn(address: string, password = PASSWORD) {
  const d = device();
  await phase(d.account, "signed-out");
  await d.account.signIn(address, password);
  return d;
}

/** Reads past the rules, as the project owner, to see what is really stored. */
async function stored(path: string): Promise<{ status: number; body: any }> {
  const res = await fetch(`http://${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, { headers: { Authorization: "Bearer owner" } });
  return { status: res.status, body: await res.json() };
}

/** What following the emailed reset link does. */
async function resetByEmail(account: AccountService, address: string, newPassword: string) {
  await account.sendPasswordReset(address);
  const codes = await (await fetch(`http://${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
  const reset = codes.oobCodes.findLast((c: { email: string; requestType: string }) => c.email === address && c.requestType === "PASSWORD_RESET");
  await confirmPasswordReset((await rawClient()).auth, reset.oobCode, newPassword);
}

async function denied(work: Promise<unknown>, what: string) {
  await assert.rejects(work, (err: { code?: string }) => err.code === "permission-denied", what);
}

/** Random bytes of any length (Web Crypto stops at 64 KiB a call). */
const randomBytes = (n: number) => new Uint8Array(nodeRandomBytes(n));
const bytes = (n: number) => Bytes.fromUint8Array(randomBytes(n));
const wrappedKey = () => ({ salt: bytes(16), iterations: 600_000, iv: bytes(12), data: bytes(48) });
const validProfile = () => ({ displayName: "Test", keyId: "0123456789abcdef0123456789abcdef", passwordKey: wrappedKey(), recoveryKey: wrappedKey(), apiKey: null, budget: null });
const manifest = (version: number) => ({ version, chunks: 1, iv: bytes(12), size: 100, sha256: bytes(32) });

test("a budget bigger than one Firestore document syncs, encrypted, between two devices", { skip }, async () => {
  const a = await signedUp();
  const sync = a.account.sync!;
  assert.equal(await sync.open(), undefined);
  const big = randomBytes(2_000_000); // random bytes don't compress, so this needs three parts
  await sync.changed(big);
  await sync.push();
  assert.equal(sync.status.state, "synced");
  await a.account.setApiKey("sk-ant-emulator-test-key");

  const profile = await stored(`users/${a.uid}`);
  assert.equal(profile.body.fields.budget.mapValue.fields.chunks.integerValue, "3");
  const parts = await stored(`users/${a.uid}/chunks`);
  assert.equal(parts.body.documents.length, 3);
  const everything = Buffer.from(JSON.stringify([profile.body, parts.body])).toString();
  assert.ok(!everything.includes("sk-ant-emulator-test-key"), "the API key is stored encrypted");
  assert.ok(!everything.includes(Buffer.from(big.subarray(0, 64)).toString("base64")), "the budget is stored encrypted");

  const b = await signedIn(a.email);
  await phase(b.account, "ready");
  assert.deepEqual(await b.account.sync!.open(), big);
  assert.equal(b.account.getApiKey(), "sk-ant-emulator-test-key");

  // A smaller save replaces the parts; the old version's parts are cleaned up.
  const small = randomBytes(1000);
  await sync.changed(small);
  await sync.push();
  let received: Uint8Array | undefined;
  b.account.sync!.attach((next) => void (received = next));
  await b.account.sync!.pull();
  assert.deepEqual(received, small);
  assert.equal((await stored(`users/${a.uid}/chunks`)).body.documents.length, 1);
});

test("a save from a device that is behind is refused as a conflict, then settled", { skip }, async () => {
  const a = await signedUp();
  await a.account.sync!.open();
  await a.account.sync!.changed(new TextEncoder().encode("base"));
  await a.account.sync!.push();
  const b = await signedIn(a.email);
  await phase(b.account, "ready");
  await b.account.sync!.open();

  await a.account.sync!.changed(new TextEncoder().encode("from A"));
  await a.account.sync!.push();
  await b.account.sync!.changed(new TextEncoder().encode("from B"));
  await b.account.sync!.push();
  assert.equal(b.account.sync!.status.state, "conflict");
  await b.account.sync!.resolve("mine");
  assert.equal(b.account.sync!.status.state, "synced");
  assert.equal((await stored(`users/${a.uid}`)).body.fields.budget.mapValue.fields.version.integerValue, "3");
});

test("wrong passwords, a password change, and an emailed reset followed by the recovery code", { skip }, async () => {
  const a = await signedUp();
  await a.account.sync!.open();
  await a.account.sync!.changed(new TextEncoder().encode("kept through it all"));
  await a.account.sync!.push();

  await assert.rejects(a.account.changePassword("not the password", "a new long passphrase"), WrongPassword);
  await a.account.changePassword(PASSWORD, "a new long passphrase");
  await assert.rejects(signedIn(a.email), /don't match/);
  const b = await signedIn(a.email, "a new long passphrase");
  await phase(b.account, "ready");

  await resetByEmail(b.account, a.email, "reset by email link");

  const c = await signedIn(a.email, "reset by email link");
  await phase(c.account, "needs-recovery");
  await c.account.recover(a.code);
  await phase(c.account, "ready");
  assert.equal(new TextDecoder().decode(await c.account.sync!.open()), "kept through it all");
});

test("a device that missed a fresh start elsewhere can't write with its old key", { skip }, async () => {
  const a = await signedUp();
  await a.account.sync!.open();
  await a.account.sync!.changed(new TextEncoder().encode("the old budget"));
  await a.account.sync!.push();

  await resetByEmail(a.account, a.email, "a fresh start password");
  const b = await signedIn(a.email, "a fresh start password");
  await phase(b.account, "needs-recovery");
  await b.account.startFresh();
  await b.account.confirmRecoveryCode();
  await phase(b.account, "ready");

  // Device A's session is still valid for a while after the reset, so only the key check stops it.
  await a.account.sync!.changed(new TextEncoder().encode("a stale edit"));
  await a.account.sync!.push();
  await phase(a.account, "needs-unlock");
  const profile = await stored(`users/${a.uid}`);
  assert.ok("nullValue" in profile.body.fields.budget, "the new budget is untouched");
  assert.ok("nullValue" in profile.body.fields.apiKey);
});

test("deleting the account removes the sign-in and every stored document", { skip }, async () => {
  const a = await signedUp();
  await a.account.sync!.open();
  await a.account.sync!.changed(randomBytes(1_000_000));
  await a.account.sync!.push();
  assert.equal((await stored(`users/${a.uid}/chunks`)).body.documents.length, 2);

  await assert.rejects(a.account.deleteAccount("not the password"), WrongPassword);
  await a.account.deleteAccount(PASSWORD);
  assert.equal((await stored(`users/${a.uid}`)).status, 404);
  assert.equal((await stored(`users/${a.uid}/chunks`)).body.documents, undefined);
  await assert.rejects(signedIn(a.email), /don't match/);
});

test("rules: nobody can read or change another person's documents", { skip }, async () => {
  const a = await signedUp();
  await a.account.sync!.open();
  await a.account.sync!.changed(randomBytes(100));
  await a.account.sync!.push();
  const theirs = doc((await rawClient()).db, "users", a.uid);

  const other = await rawClient(email());
  const victim = doc(other.db, "users", a.uid);
  await denied(getDoc(victim), "another user reads the profile");
  await denied(getDoc(doc(victim, "chunks", "1_0")), "another user reads a part");
  await denied(updateDoc(victim, { displayName: "mallory" }), "another user edits the profile");
  await denied(setDoc(doc(victim, "chunks", "2_0"), { data: bytes(10) }), "another user adds a part");
  await denied(deleteDoc(victim), "another user deletes the profile");
  await denied(setDoc(doc(other.db, "users", "someone-else"), validProfile()), "creating a profile for another uid");
  await denied(getDoc(theirs), "a signed-out client reads the profile");
  await denied(getDoc(doc(other.db, "elsewhere", "x")), "documents outside users/");
});

test("rules: only the shapes the app writes are accepted", { skip }, async () => {
  const me = await rawClient(email());
  const profile = doc(me.db, "users", me.uid);
  const part = (id: string) => doc(profile, "chunks", id);

  await denied(setDoc(profile, { ...validProfile(), extra: true }), "an unknown field");
  await denied(setDoc(profile, { ...validProfile(), keyId: "not-hex" }), "a malformed key id");
  await denied(setDoc(profile, { ...validProfile(), displayName: "x".repeat(61) }), "a long display name");
  await denied(setDoc(profile, { ...validProfile(), passwordKey: { ...wrappedKey(), iterations: 1000 } }), "a weak key derivation");
  await denied(setDoc(profile, { ...validProfile(), apiKey: { iv: bytes(12), data: bytes(2000) } }), "an oversized API key");
  await denied(setDoc(profile, { ...validProfile(), budget: manifest(1) }), "a new profile that claims a budget");
  await setDoc(profile, validProfile());

  await denied(setDoc(part("1_0"), { data: bytes(10) }), "a part without its manifest");
  await denied(updateDoc(profile, { budget: manifest(2) }), "a manifest that skips a version");
  const first = writeBatch(me.db);
  first.update(profile, { budget: manifest(1) });
  first.set(part("1_0"), { data: bytes(10) });
  await first.commit();

  await denied(setDoc(part("1_0"), { data: bytes(10) }), "rewriting a stored part");
  await denied(setDoc(part("2_0"), { data: bytes(10) }), "a part for a version the manifest isn't at");
  for (const [id, data, what] of [
    ["2_0", { data: bytes(960_000) }, "an oversized part"],
    ["2_0", { data: bytes(10), note: "x" }, "a part with extra fields"],
    ["abc", { data: bytes(10) }, "a malformed part id"],
  ] as const) {
    const batch = writeBatch(me.db);
    batch.update(profile, { budget: manifest(2) });
    batch.set(part(id), data);
    await denied(batch.commit(), what);
  }
  const jump = writeBatch(me.db);
  jump.update(profile, { budget: manifest(3) });
  jump.set(part("3_0"), { data: bytes(10) });
  await denied(jump.commit(), "jumping two versions with parts");

  await deleteDoc(part("1_0"));
  await deleteDoc(profile);
});
