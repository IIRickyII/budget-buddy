import { useState } from "react";
import { checkNewPassword } from "../cloud/account.ts";
import type { AccountService } from "../cloud/account.ts";
import { ErrorNote, Field } from "../components/ui.tsx";
import { AuthPage, messageOf, PasswordField, useAction } from "./parts.tsx";
import { SignOutLink } from "./SignOutLink.tsx";

export function Recover({ account, email, weakPassword }: { account: AccountService; email: string; weakPassword: boolean }) {
  const [mode, setMode] = useState<"code" | "previous" | "start-over">("code");
  if (weakPassword) return <StrongerPassword account={account} email={email} />;
  if (mode === "start-over") return <StartOver account={account} email={email} onBack={() => setMode("code")} />;
  if (mode === "previous") return <PreviousPassword account={account} onBack={() => setMode("code")} />;
  return <RecoveryCodeForm account={account} onPrevious={() => setMode("previous")} onStartOver={() => setMode("start-over")} />;
}

function RecoveryCodeForm({ account, onPrevious, onStartOver }: { account: AccountService; onPrevious: () => void; onStartOver: () => void }) {
  const [code, setCode] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const { busy, error, run } = useAction();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return setFieldError("Enter your recovery code.");
    setFieldError(undefined);
    await run(() => account.recover(code));
  };

  return (
    <AuthPage
      title="Enter your recovery code"
      intro="Your password no longer opens your budget, usually because it was reset by email. Your budget is encrypted with a key that only your previous password or your recovery code can open. Use the newest recovery code you saved."
    >
      <form onSubmit={submit} noValidate>
        <div className="stack">
          <Field label="Recovery code" hint="Dashes, spaces and capital letters don't matter." error={fieldError}>
            {(p) => <input {...p} className="mono" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} autoFocus />}
          </Field>
          <ErrorNote message={error} />
          <button className="btn btn-primary" disabled={busy}>{busy ? "Checking the code" : "Unlock budget"}</button>
        </div>
      </form>
      <p className="auth-links">
        <button type="button" className="link-btn" onClick={onPrevious}>I changed my password recently</button>
        <button type="button" className="link-btn" onClick={onStartOver}>I don't have my recovery code</button>
      </p>
      <SignOutLink account={account} />
    </AuthPage>
  );
}

function PreviousPassword({ account, onBack }: { account: AccountService; onBack: () => void }) {
  const [previous, setPrevious] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const { busy, error, run } = useAction();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!previous) return setFieldError("Enter your previous password.");
    setFieldError(undefined);
    await run(() => account.recoverWithPreviousPassword(previous));
  };

  return (
    <AuthPage title="Use your previous password" intro="If a password change didn't finish, your previous password still opens your budget. It is then locked with the password you just signed in with.">
      <form onSubmit={submit} noValidate>
        <div className="stack">
          <PasswordField label="Previous password" value={previous} onChange={setPrevious} autoComplete="current-password" error={fieldError} />
          <ErrorNote message={error} />
          <div className="btn-row">
            <button className="btn btn-primary" disabled={busy}>{busy ? "Unlocking" : "Unlock budget"}</button>
            <button type="button" className="btn btn-secondary" onClick={onBack}>Go back</button>
          </div>
        </div>
      </form>
    </AuthPage>
  );
}

function StrongerPassword({ account, email }: { account: AccountService; email: string }) {
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fe, setFe] = useState<{ next?: string; confirm?: string }>({});
  const { busy, error, run } = useAction();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const f: typeof fe = {};
    try {
      checkNewPassword(next, email);
    } catch (err) {
      f.next = messageOf(err);
    }
    if (!f.next && confirm !== next) f.confirm = "The two passwords don't match.";
    setFe(f);
    if (f.next || f.confirm) return;
    await run(() => account.replaceResetPassword(next));
  };

  return (
    <AuthPage title="Choose a stronger password" intro="The password you set on the reset page is shorter than Budget Buddy allows. Your password also locks your encrypted budget, so choose a new one before you unlock it.">
      <form onSubmit={submit} noValidate>
        <div className="stack">
          <PasswordField label="New password" value={next} onChange={setNext} autoComplete="new-password" hint="At least 12 characters. A few unrelated words make a strong, memorable password." error={fe.next} />
          <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" error={fe.confirm} toggle={false} />
          <ErrorNote message={error} />
          <button className="btn btn-primary" disabled={busy}>{busy ? "Saving" : "Save password"}</button>
        </div>
      </form>
      <SignOutLink account={account} />
    </AuthPage>
  );
}

function StartOver({ account, email, onBack }: { account: AccountService; email: string; onBack: () => void }) {
  const [confirm, setConfirm] = useState("");
  const { busy, error, run } = useAction();

  const erase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (confirm !== "START OVER") return;
    await run(() => account.startFresh());
  };

  return (
    <AuthPage title="Start over with an empty budget">
      <p className="notice notice-warn">This permanently deletes the budget saved in your account ({email}) on every device. It can't be undone. You start again with an empty budget.</p>
      <form onSubmit={erase} noValidate>
        <div className="stack">
          <Field label="Type START OVER to confirm">
            {(p) => <input {...p} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} autoFocus />}
          </Field>
          <ErrorNote message={error} />
          <div className="btn-row">
            <button className="btn btn-danger-solid" disabled={busy || confirm !== "START OVER"}>{busy ? "Deleting" : "Delete the saved budget"}</button>
            <button type="button" className="btn btn-secondary" onClick={onBack}>Go back</button>
          </div>
        </div>
      </form>
    </AuthPage>
  );
}
