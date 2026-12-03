import { test } from "node:test";
import assert from "node:assert/strict";
import { AccountService, UnsyncedChanges, type Phase } from "../src/web/cloud/account.ts";
import {
  gunzip,
  gzip,
  newRecoveryCode,
  normalizeRecoveryCode,
  purpose,
  seal,
  toBytes,
  unseal,
  unwrapDataKey,
  importDataKey,
  newDataKey,
  wrapDataKey,
  WrongSecret,
  RECOVERY_ITERATIONS,
} from "../src/web/cloud/crypto.ts";
import { AccountError, KeyChanged, WrongPassword } from "../src/web/cloud/types.ts";
import { FakeAuth, FakeServer, MemoryCache } from "./helpers/fake-cloud.ts";

// Accounts, end-to-end encryption and sync, against an in-memory server with
// several devices. The real Firebase code is tested against the emulators.

const PASSWORD = "correct horse battery staple";
const EMAIL = "asha@example.com";
const bytes = (text: string) => toBytes(new TextEncoder().encode(text));
const text = (b: Uint8Array | undefined) => (b ? new TextDecoder().decode(b) : undefined);

function device(server: FakeServer, legacy?: Uint8Array) {
  const auth = new FakeAuth(server);
  const cache = new MemoryCache();
  let old = legacy;
  const account = new AccountService({ auth, store: server.store, cache, legacy: { load: async () => old, remove: async () => void (old = undefined) } });
  account.start();
  return { account, auth, cache };
}

/** A second app instance on the same device: same session and storage, fresh memory. */
function sameDevice(d: ReturnType<typeof device>, server: FakeServer) {
  const account = new AccountService({ auth: d.auth, store: server.store, cache: d.cache, legacy: { load: async () => undefined, remove: async () => {} } });
  account.start();
  return { ...d, account };
}

async function phase(account: AccountService, kind: Phase["kind"]) {
  for (let i = 0; i < 100 && account.phase.kind !== kind; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(account.phase.kind, kind);
  return account.phase;
}

async function signedUp(server: FakeServer) {
  const d = device(server);
  await phase(d.account, "signed-out");
  await d.account.signUp({ displayName: "Asha", email: EMAIL, password: PASSWORD });
  const shown = await phase(d.account, "recovery-code");
  const code = (shown as Extract<Phase, { kind: "recovery-code" }>).code;
  await d.account.confirmRecoveryCode();
  await phase(d.account, "ready");
  return { ...d, code };
}

test("crypto: keys round-trip, the wrong secret fails, and ciphertext is bound to its user and purpose", async () => {
  const raw = newDataKey();
  const wrapped = await wrapDataKey(raw, PASSWORD, RECOVERY_ITERATIONS, purpose("u1", "data-key"));
  assert.deepEqual(await unwrapDataKey(wrapped, PASSWORD, purpose("u1", "data-key")), raw);
  await assert.rejects(unwrapDataKey(wrapped, "wrong password!!", purpose("u1", "data-key")), WrongSecret);
  await assert.rejects(unwrapDataKey(wrapped, PASSWORD, purpose("u2", "data-key")), WrongSecret, "another user's context can't unwrap it");

  const key = await importDataKey(raw);
  const sealed = await seal(key, bytes("rent 25000"), purpose("u1", "budget"));
  assert.equal(text(await unseal(key, sealed, purpose("u1", "budget"))), "rent 25000");
  await assert.rejects(unseal(key, sealed, purpose("u1", "api-key")), WrongSecret, "a budget blob can't pass as the API key");
  sealed.data[0] ^= 1;
  await assert.rejects(unseal(key, sealed, purpose("u1", "budget")), WrongSecret, "tampering is detected");

  const big = bytes("x".repeat(100_000));
  const packed = await gzip(big);
  assert.ok(packed.length < 2_000);
  assert.deepEqual(await gunzip(packed), big);
});

test("crypto: recovery codes are 25 characters and forgive how they're typed", () => {
  const code = newRecoveryCode();
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){4}$/);
  assert.equal(normalizeRecoveryCode(code.toLowerCase().replaceAll("-", " ")), code.replaceAll("-", ""));
  assert.equal(normalizeRecoveryCode("ABCDE-12345"), "", "too short");
  assert.notEqual(newRecoveryCode(), code);
});

test("sign-up shows a recovery code, then the budget and API key sync to a second device, encrypted", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  assert.match(a.code, /^[0-9A-Z]{5}-/);

  const sync = a.account.sync!;
  assert.equal(await sync.open(), undefined, "a new account starts with no budget");
  await sync.changed(bytes("budget v1"));
  await sync.push();
  assert.equal(sync.status.state, "synced");
  await a.account.setApiKey("sk-ant-test-key-123");

  // Nothing readable reaches the server.
  const stored = JSON.stringify([...server.profiles.values(), ...server.budgets.values()], (_, v) => (v instanceof Uint8Array ? Buffer.from(v).toString("latin1") : v));
  for (const secret of ["sk-ant-test-key-123", "budget v1", PASSWORD, a.code.replaceAll("-", "")]) assert.ok(!stored.includes(secret), `server holds no plain ${secret}`);

  const b = device(server);
  await phase(b.account, "signed-out");
  await b.account.signIn(EMAIL, PASSWORD);
  await phase(b.account, "ready");
  assert.equal(text(await b.account.sync!.open()), "budget v1");
  assert.equal(b.account.getApiKey(), "sk-ant-test-key-123");

  // A change on device A reaches B on its next pull.
  let swapped: string | undefined;
  b.account.sync!.attach((next) => void (swapped = text(next)));
  await sync.changed(bytes("budget v2"));
  await sync.push();
  await b.account.sync!.pull();
  assert.equal(swapped, "budget v2");
});

test("a restored session on the same device unlocks without the password; a cleared device asks for it", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  const again = sameDevice(a, server);
  await phase(again.account, "ready");

  await a.cache.delete(`key:${a.auth.current!.uid}`);
  const cleared = sameDevice(a, server);
  await phase(cleared.account, "needs-unlock");
  await assert.rejects(cleared.account.unlock("not my password"), WrongPassword);
  await cleared.account.unlock(PASSWORD);
  await phase(cleared.account, "ready");
});

test("after an emailed password reset, the recovery code restores the budget; without it, a fresh start", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  await a.account.sync!.changed(bytes("my budget"));
  await a.account.sync!.push();

  server.resetPassword(EMAIL, "a brand new passphrase");
  const b = device(server);
  await phase(b.account, "signed-out");
  await b.account.signIn(EMAIL, "a brand new passphrase");
  await phase(b.account, "needs-recovery");
  await assert.rejects(b.account.recover("not a code"), /25 letters and numbers/);
  await assert.rejects(b.account.recover(newRecoveryCode()), /doesn't match/);
  await b.account.recover(a.code.toLowerCase());
  await phase(b.account, "ready");
  assert.equal(text(await b.account.sync!.open()), "my budget");

  // The new password now unlocks directly.
  const c = device(server);
  await phase(c.account, "signed-out");
  await c.account.signIn(EMAIL, "a brand new passphrase");
  await phase(c.account, "ready");

  // Lost the code too: start fresh. The old budget is gone and old devices drop their key.
  server.resetPassword(EMAIL, "yet another passphrase");
  const d = device(server);
  await phase(d.account, "signed-out");
  await d.account.signIn(EMAIL, "yet another passphrase");
  await phase(d.account, "needs-recovery");
  await d.account.startFresh();
  const fresh = await phase(d.account, "recovery-code");
  assert.equal((fresh as Extract<Phase, { kind: "recovery-code" }>).reason, "fresh-start");
  assert.equal(server.budgets.size, 0);
  const oldDevice = sameDevice(a, server);
  await phase(oldDevice.account, "needs-unlock");
  assert.equal(await a.cache.get(`budget:${a.auth.current!.uid}`), undefined, "the stale copy was removed");
});

test("a device that missed a fresh start elsewhere drops its old key instead of writing with it", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  await a.account.sync!.changed(bytes("old budget"));
  await a.account.sync!.push();
  const c = device(server);
  await phase(c.account, "signed-out");
  await c.account.signIn(EMAIL, PASSWORD);
  await phase(c.account, "ready");
  await c.account.sync!.open();

  // On device B: the password is reset by email and the recovery code is lost, so B starts fresh.
  server.resetPassword(EMAIL, "a fresh passphrase here");
  const b = device(server);
  await phase(b.account, "signed-out");
  await b.account.signIn(EMAIL, "a fresh passphrase here");
  await phase(b.account, "needs-recovery");
  await b.account.startFresh();
  await b.account.confirmRecoveryCode();
  await phase(b.account, "ready");
  const uid = b.auth.current!.uid;
  const freshKeyId = server.profiles.get(uid)!.keyId;

  // Device A, still open with the old key, saves a change: refused, and A asks to be unlocked again.
  await a.account.sync!.changed(bytes("stale edit"));
  await a.account.sync!.push();
  await phase(a.account, "needs-unlock");
  assert.equal(server.budgets.has(uid), false, "nothing was written with the old key");
  assert.equal(a.cache.map.size, 0, "the old key and copy are gone from device A");
  await a.account.unlock("a fresh passphrase here");
  await phase(a.account, "ready");
  assert.equal(await a.account.sync!.open(), undefined, "A now sees the new, empty budget");

  // Device C notices on its next check, and can't store an API key with the old key either.
  await assert.rejects(c.account.setApiKey("sk-ant-stale-key"), KeyChanged);
  await phase(c.account, "needs-unlock");
  assert.equal(server.profiles.get(uid)!.apiKey, null);
  assert.equal(server.profiles.get(uid)!.keyId, freshKeyId);

  const d = await (async () => {
    const x = device(server);
    await phase(x.account, "signed-out");
    await x.account.signIn(EMAIL, "a fresh passphrase here");
    await phase(x.account, "ready");
    await x.account.sync!.open();
    return x;
  })();
  server.profiles.delete(uid); // the account removed elsewhere
  await d.account.sync!.pull();
  await phase(d.account, "needs-unlock");
});

test("a copy left from before a fresh start is never shown or uploaded after signing in again", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  await a.account.sync!.changed(bytes("deleted budget"));
  await a.account.sync!.push();
  // An edit that never reached the account, then the session ends on its own (a reset elsewhere revokes it).
  server.offline = true;
  await a.account.sync!.changed(bytes("deleted budget, edited offline"));
  await a.account.sync!.push();
  server.offline = false;
  await a.auth.signOut();
  await phase(a.account, "signed-out");
  assert.equal(text((await a.cache.get<{ bytes: Uint8Array }>(`budget:${a.auth.server.users.values().next().value!.uid}`))?.bytes), "deleted budget, edited offline", "unsynced edits are kept for the next sign-in");

  // Meanwhile another device resets the password, starts over and saves a new budget.
  server.resetPassword(EMAIL, "the new start password");
  const c = device(server);
  await phase(c.account, "signed-out");
  await c.account.signIn(EMAIL, "the new start password");
  await phase(c.account, "needs-recovery");
  await c.account.startFresh();
  await c.account.confirmRecoveryCode();
  await phase(c.account, "ready");
  await c.account.sync!.open();
  await c.account.sync!.changed(bytes("the new budget"));
  await c.account.sync!.push();
  const uid = c.auth.current!.uid;

  await a.account.signIn(EMAIL, "the new start password");
  await phase(a.account, "ready");
  assert.equal(text(await a.account.sync!.open()), "the new budget", "the old copy was dropped, not shown");
  assert.equal(server.budgets.get(uid)!.version, 1, "and nothing was uploaded over the new budget");
});

test("reopening offline opens the device's copy; signing out then refuses to lose unsynced edits", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.setApiKey("sk-ant-offline-test");
  await a.account.sync!.open();
  await a.account.sync!.changed(bytes("synced"));
  await a.account.sync!.push();
  server.offline = true;
  await a.account.sync!.changed(bytes("edited offline"));
  await a.account.sync!.push();

  const again = sameDevice(a, server);
  await phase(again.account, "ready");
  assert.equal(text(await again.account.sync!.open()), "edited offline");
  assert.equal(again.account.getApiKey(), null, "the API key waits for the network");
  await assert.rejects(again.account.signOut(), UnsyncedChanges);

  server.offline = false;
  await again.account.reconnect();
  assert.equal(again.account.getApiKey(), "sk-ant-offline-test");
  await again.account.sync!.push();
  assert.equal(again.account.sync!.status.state, "synced");
});

test("a device whose account was deleted elsewhere signs out on its next start instead of opening the old copy", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  await a.account.sync!.changed(bytes("the budget"));
  await a.account.sync!.push();
  const b = device(server);
  await phase(b.account, "signed-out");
  await b.account.signIn(EMAIL, PASSWORD);
  await phase(b.account, "ready");
  await b.account.deleteAccount(PASSWORD);

  server.readsFail = true; // Firestore can't get a token for the deleted account and reports being offline
  const again = sameDevice(a, server);
  await phase(again.account, "signed-out");
  assert.equal(a.cache.map.size, 0, "the deleted account's copy and key are gone from this device");
});

test("signing out from the unlock screen refuses to drop changes that never reached the account", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  server.offline = true;
  await a.account.sync!.changed(bytes("unsynced"));
  await a.account.sync!.push();
  server.offline = false;
  await a.cache.delete(`key:${a.auth.current!.uid}`);
  const again = sameDevice(a, server);
  await phase(again.account, "needs-unlock");
  await assert.rejects(again.account.signOut(), UnsyncedChanges);
  await again.account.signOut({ force: true });
  await phase(again.account, "signed-out");
  assert.equal(a.cache.map.size, 0);
});

test("after signing out, a late save keeps nothing on the device", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  const sync = a.account.sync!;
  await sync.open();
  await a.account.signOut();
  await sync.changed(bytes("a save that arrived late"));
  assert.equal(a.cache.map.size, 0);
});

test("a newer version never replaces an edit the page hasn't saved yet; the edit's upload reports the conflict", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  await a.account.sync!.changed(bytes("base"));
  await a.account.sync!.push();
  const b = device(server);
  await phase(b.account, "signed-out");
  await b.account.signIn(EMAIL, PASSWORD);
  await phase(b.account, "ready");
  await b.account.sync!.open();
  let pageBusy = true;
  b.account.sync!.attach(() => !pageBusy); // the page has an edit waiting to be saved

  await a.account.sync!.changed(bytes("from A"));
  await a.account.sync!.push();
  await b.account.sync!.pull();
  pageBusy = false;
  await b.account.sync!.changed(bytes("from B, made before the pull"));
  await b.account.sync!.push();
  assert.equal(b.account.sync!.status.state, "conflict");
});

test("a short password set on the reset page must be replaced before the budget is unlocked with it", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  await a.account.sync!.changed(bytes("kept"));
  await a.account.sync!.push();
  server.resetPassword(EMAIL, "abc123");
  const b = device(server);
  await phase(b.account, "signed-out");
  await b.account.signIn(EMAIL, "abc123");
  const shown = await phase(b.account, "needs-recovery");
  assert.equal((shown as Extract<Phase, { kind: "needs-recovery" }>).weakPassword, true);
  await assert.rejects(b.account.recover(a.code), /new password first/);
  await assert.rejects(b.account.startFresh(), /new password first/);
  await assert.rejects(b.account.replaceResetPassword("still short"), /at least 12/);
  await b.account.replaceResetPassword("a much longer passphrase");
  await b.account.recover(a.code);
  await phase(b.account, "ready");

  const c = device(server);
  await phase(c.account, "signed-out");
  await c.account.signIn(EMAIL, "a much longer passphrase");
  await phase(c.account, "ready");
  assert.equal(text(await c.account.sync!.open()), "kept");
});

test("a password change that didn't finish can be completed with the previous password", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  await a.account.sync!.changed(bytes("kept"));
  await a.account.sync!.push();
  server.offline = true; // the sign-in service takes the new password, then the account can't be reached
  await assert.rejects(a.account.changePassword(PASSWORD, "the next passphrase"));
  server.offline = false;

  const b = device(server);
  await phase(b.account, "signed-out");
  await b.account.signIn(EMAIL, "the next passphrase");
  await phase(b.account, "needs-recovery");
  await assert.rejects(b.account.recoverWithPreviousPassword("a wrong guess here"), /doesn't open your budget/);
  await b.account.recoverWithPreviousPassword(PASSWORD);
  await phase(b.account, "ready");
  assert.equal(text(await b.account.sync!.open()), "kept");
});

test("an older save passed off as a newer version is refused", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  await a.account.sync!.changed(bytes("version one"));
  await a.account.sync!.push();
  const uid = a.auth.current!.uid;
  const first = structuredClone(server.budgets.get(uid)!);
  await a.account.sync!.changed(bytes("version two"));
  await a.account.sync!.push();
  server.budgets.set(uid, { version: 2, sealed: first.sealed });

  const b = device(server);
  await phase(b.account, "signed-out");
  await b.account.signIn(EMAIL, PASSWORD);
  await phase(b.account, "ready");
  assert.equal(await b.account.sync!.open(), undefined, "version one's ciphertext doesn't open as version two");
  assert.notEqual(b.account.sync!.status.state, "synced");
});

test("a session ended elsewhere (a password change on another device) leaves no budget or key behind", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  await a.account.sync!.changed(bytes("synced"));
  await a.account.sync!.push();
  assert.ok(a.cache.map.size > 0);
  await a.auth.signOut(); // the sign-in service ends the session; the app didn't sign out
  await phase(a.account, "signed-out");
  assert.equal(a.cache.map.size, 0);
});

test("changing the password keeps the budget; a new recovery code replaces the old one", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await assert.rejects(a.account.changePassword(PASSWORD, "too short"), AccountError);
  await assert.rejects(a.account.changePassword("wrong current pw", "a long new passphrase"), WrongPassword);
  await a.account.changePassword(PASSWORD, "a long new passphrase");

  const b = device(server);
  await phase(b.account, "signed-out");
  await assert.rejects(b.account.signIn(EMAIL, PASSWORD), /don't match/);
  await b.account.signIn(EMAIL, "a long new passphrase");
  await phase(b.account, "ready");

  await b.account.newRecoveryCode("a long new passphrase");
  const shown = await phase(b.account, "recovery-code");
  const newCode = (shown as Extract<Phase, { kind: "recovery-code" }>).code;
  b.account.backToApp();
  await phase(b.account, "ready");

  server.resetPassword(EMAIL, "after another reset");
  const c = device(server);
  await phase(c.account, "signed-out");
  await c.account.signIn(EMAIL, "after another reset");
  await phase(c.account, "needs-recovery");
  await assert.rejects(c.account.recover(a.code), /doesn't match/, "the old code no longer works");
  await c.account.recover(newCode);
  await phase(c.account, "ready");
});

test("two devices editing at once: the second save is a conflict, settled either way", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  await a.account.sync!.changed(bytes("base"));
  await a.account.sync!.push();
  const b = device(server);
  await phase(b.account, "signed-out");
  await b.account.signIn(EMAIL, PASSWORD);
  await phase(b.account, "ready");
  await b.account.sync!.open();
  let shownOnB: string | undefined;
  b.account.sync!.attach((next) => void (shownOnB = text(next)));

  await a.account.sync!.changed(bytes("edited on A"));
  await a.account.sync!.push();
  await b.account.sync!.changed(bytes("edited on B"));
  await b.account.sync!.push();
  assert.equal(b.account.sync!.status.state, "conflict");

  await b.account.sync!.resolve("theirs");
  assert.equal(shownOnB, "edited on A");
  assert.equal(b.account.sync!.status.state, "synced");

  // Again, but B keeps its own version this time.
  await a.account.sync!.changed(bytes("A again"));
  await a.account.sync!.push();
  await b.account.sync!.changed(bytes("B wins"));
  await b.account.sync!.push();
  assert.equal(b.account.sync!.status.state, "conflict");
  await b.account.sync!.resolve("mine");
  assert.equal(b.account.sync!.status.state, "synced");
  let shownOnA: string | undefined;
  a.account.sync!.attach((next) => void (shownOnA = text(next)));
  await a.account.sync!.pull();
  assert.equal(shownOnA, "B wins");
});

test("offline: changes wait on the device, sign-out refuses to lose them unless forced", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  server.offline = true;
  await a.account.sync!.changed(bytes("made offline"));
  await a.account.sync!.push();
  assert.equal(a.account.sync!.status.state, "offline");
  await assert.rejects(a.account.signOut(), UnsyncedChanges);

  server.offline = false;
  await a.account.sync!.push();
  assert.equal(a.account.sync!.status.state, "synced");
  assert.equal(server.budgets.get(a.auth.current!.uid)?.version, 1);

  server.offline = true;
  await a.account.sync!.changed(bytes("lost on purpose"));
  await a.account.signOut({ force: true });
  await phase(a.account, "signed-out");
  assert.equal(a.cache.map.size, 0, "nothing of the account is left on the device");
});

test("deleting the account removes it from the server and the device", async () => {
  const server = new FakeServer();
  const a = await signedUp(server);
  await a.account.sync!.open();
  await a.account.sync!.changed(bytes("to be deleted"));
  await a.account.sync!.push();
  const uid = a.auth.current!.uid;
  await assert.rejects(a.account.deleteAccount("wrong password!"), WrongPassword);
  await a.account.deleteAccount(PASSWORD);
  assert.equal(server.users.size, 0);
  assert.equal(server.profiles.has(uid), false);
  assert.equal(server.budgets.has(uid), false);
  assert.equal(a.cache.map.size, 0);
  await phase(a.account, "signed-out");
});

test("a budget saved before accounts can be brought into a new account", async () => {
  const server = new FakeServer();
  const d = device(server, bytes("pre-account budget"));
  await phase(d.account, "signed-out");
  await d.account.signUp({ displayName: "", email: "new@example.com", password: PASSWORD });
  await phase(d.account, "recovery-code");
  await d.account.confirmRecoveryCode();
  await phase(d.account, "offer-import");
  await d.account.answerImport(true);
  await phase(d.account, "ready");
  assert.equal(text(await d.account.sync!.open()), "pre-account budget");
  await d.account.sync!.push();
  assert.equal(server.budgets.get(d.auth.current!.uid)?.version, 1);
});

test("sign-up rejects short passwords and passwords containing the email name", async () => {
  const server = new FakeServer();
  const d = device(server);
  await phase(d.account, "signed-out");
  await assert.rejects(d.account.signUp({ displayName: "", email: "x@example.com", password: "short" }), /at least 12/);
  await assert.rejects(d.account.signUp({ displayName: "", email: "ashaverma@example.com", password: "ashaverma-1234567" }), /email address/);
  assert.equal(server.users.size, 0, "nothing was created");
});
