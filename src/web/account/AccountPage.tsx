import { useState } from "react";
import { checkNewPassword, UnsyncedChanges } from "../cloud/account.ts";
import type { AccountService } from "../cloud/account.ts";
import { useAccount, usePhase } from "../cloud/session.ts";
import { useApp } from "../app-state.tsx";
import { ErrorNote, Field, PageHead } from "../components/ui.tsx";
import { messageOf, PasswordField, useAction } from "./parts.tsx";

function Profile({ account }: { account: AccountService }) {
  const phase = usePhase(account);
  const user = phase.kind === "ready" ? phase.user : account.user;
  const { toast } = useApp();
  const [name, setName] = useState(user?.displayName ?? "");
  const saveName = useAction();
  const verify = useAction();
  const [sent, setSent] = useState(false);
  if (!user) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await saveName.run(() => account.updateDisplayName(name))) toast("Name saved.");
  };
  const resend = async () => {
    if (await verify.run(() => account.sendVerification())) setSent(true);
  };
  const check = async () => {
    if (await verify.run(() => account.refreshUser())) toast("Checked your email status.");
  };
  return (
    <>
      <form onSubmit={submit} noValidate>
        <div className="stack">
          <Field label="Name (optional)">{(p) => <input {...p} autoComplete="name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <ErrorNote message={saveName.error} />
          <div><button className="btn btn-primary" disabled={saveName.busy}>{saveName.busy ? "Saving" : "Save name"}</button></div>
        </div>
      </form>
      <h3>Email</h3>
      <p>
        <span className="mono">{user.email}</span>{" "}
        {user.emailVerified ? <span className="status-good">Verified</span> : <span className="muted">Not verified yet</span>}
      </p>
      {user.emailVerified ? null : (
        <>
          <p className="small muted">We sent a link to this address. Open it, then come back and tell us.</p>
          <ErrorNote message={verify.error} />
          {sent ? <p className="small" role="status">The link is on its way.</p> : null}
          <div className="btn-row">
            <button type="button" className="btn btn-secondary" disabled={verify.busy} onClick={() => void resend()}>Send the link again</button>
            <button type="button" className="btn btn-secondary" disabled={verify.busy} onClick={() => void check()}>I've verified it</button>
          </div>
        </>
      )}
    </>
  );
}

function ChangePassword({ account }: { account: AccountService }) {
  const { toast } = useApp();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fe, setFe] = useState<{ current?: string; next?: string; confirm?: string }>({});
  const { busy, error, run } = useAction();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const f: typeof fe = {};
    if (!current) f.current = "Enter your current password.";
    try {
      checkNewPassword(next, account.user?.email ?? "");
    } catch (err) {
      f.next = messageOf(err);
    }
    if (!f.next && confirm !== next) f.confirm = "The two passwords don't match.";
    setFe(f);
    if (f.current || f.next || f.confirm) return;
    if (await run(() => account.changePassword(current, next))) {
      setCurrent("");
      setNext("");
      setConfirm("");
      toast("Password changed.");
    }
  };
  return (
    <form onSubmit={submit} noValidate>
      <div className="stack">
        <PasswordField label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" error={fe.current} />
        <PasswordField label="New password" value={next} onChange={setNext} autoComplete="new-password" hint="At least 12 characters. A few unrelated words make a strong, memorable password." error={fe.next} />
        <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" error={fe.confirm} toggle={false} />
        <ErrorNote message={error} />
        <div><button className="btn btn-primary" disabled={busy}>{busy ? "Changing" : "Change password"}</button></div>
      </div>
    </form>
  );
}

function RecoverySection({ account }: { account: AccountService }) {
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [fe, setFe] = useState<string | undefined>();
  const { busy, error, run } = useAction();
  if (!asking) {
    return (
      <>
        <p>Your recovery code is the only way back into your budget if your password is reset. Getting a new one makes the old one stop working.</p>
        <button type="button" className="btn btn-secondary" onClick={() => setAsking(true)}>Get a new recovery code</button>
      </>
    );
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return setFe("Enter your password.");
    setFe(undefined);
    await run(() => account.newRecoveryCode(password));
  };
  return (
    <form onSubmit={submit} noValidate>
      <div className="stack">
        <PasswordField label="Your password" value={password} onChange={setPassword} autoComplete="current-password" error={fe} hint="We ask again to be sure it's you. The old code stops working." />
        <ErrorNote message={error} />
        <div className="btn-row">
          <button className="btn btn-primary" disabled={busy}>{busy ? "Working" : "Get a new recovery code"}</button>
          <button type="button" className="btn btn-secondary" onClick={() => { setAsking(false); setPassword(""); }}>Cancel</button>
        </div>
      </div>
    </form>
  );
}

function SignOutSection({ account }: { account: AccountService }) {
  const { busy, error, run, setError } = useAction();
  const [unsynced, setUnsynced] = useState(false);
  const out = (force: boolean) =>
    run(async () => {
      try {
        await account.signOut({ force });
      } catch (err) {
        if (err instanceof UnsyncedChanges) {
          setUnsynced(true);
          setError(err.message);
          return;
        }
        throw err;
      }
    });
  return (
    <>
      <p>Signing out removes your budget and key from this device. Your budget stays in your account.</p>
      <ErrorNote message={error} />
      <div className="btn-row">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void out(false)}>Sign out</button>
        {unsynced ? <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void out(true)}>Sign out anyway</button> : null}
      </div>
    </>
  );
}

function DeleteSection({ account }: { account: AccountService }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fe, setFe] = useState<string | undefined>();
  const { busy, error, run } = useAction();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return setFe("Enter your password.");
    setFe(undefined);
    await run(() => account.deleteAccount(password));
  };
  return (
    <form onSubmit={submit} noValidate>
      <div className="stack">
        <p>This deletes your account and your saved budget everywhere, including on your other devices. It can't be undone. Download a backup from Settings first if you want a copy.</p>
        <PasswordField label="Your password" value={password} onChange={setPassword} autoComplete="current-password" error={fe} />
        <Field label="Type DELETE to confirm">
          {(p) => <input {...p} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />}
        </Field>
        <ErrorNote message={error} />
        <div><button className="btn btn-danger-solid" disabled={busy || confirm !== "DELETE"}>{busy ? "Deleting" : "Delete account"}</button></div>
      </div>
    </form>
  );
}

export function AccountPage() {
  const account = useAccount();
  if (!account) return null;
  return (
    <>
      <PageHead title="Account" />
      <section className="card" aria-labelledby="a-profile"><h2 id="a-profile">You</h2><Profile account={account} /></section>
      <section className="card" aria-labelledby="a-pw"><h2 id="a-pw">Change password</h2><ChangePassword account={account} /></section>
      <section className="card" aria-labelledby="a-rec"><h2 id="a-rec">Recovery code</h2><RecoverySection account={account} /></section>
      <section className="card" aria-labelledby="a-out"><h2 id="a-out">Sign out</h2><SignOutSection account={account} /></section>
      <section className="card" aria-labelledby="a-del"><h2 id="a-del">Delete account</h2><DeleteSection account={account} /></section>
    </>
  );
}
