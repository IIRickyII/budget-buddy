import { useState } from "react";
import type { AccountService } from "../cloud/account.ts";
import { ErrorNote, Field } from "../components/ui.tsx";
import { AuthPage, PasswordField, useAction } from "./parts.tsx";

export function SignIn({ account, onSignUp, onForgot }: { account: AccountService; onSignUp: () => void; onForgot: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldError, setFieldError] = useState<{ email?: string; password?: string }>({});
  const { busy, error, run } = useAction();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = { email: email.trim() ? undefined : "Enter your email address.", password: password ? undefined : "Enter your password." };
    setFieldError(next);
    if (next.email || next.password) return;
    await run(() => account.signIn(email, password));
  };

  return (
    <AuthPage title="Sign in">
      <form onSubmit={submit} noValidate>
        <div className="stack">
          <Field label="Email" error={fieldError.email}>
            {(p) => <input {...p} type="email" name="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />}
          </Field>
          <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="current-password" error={fieldError.password} />
          <ErrorNote message={error} />
          <button className="btn btn-primary" disabled={busy}>{busy ? "Signing in" : "Sign in"}</button>
        </div>
      </form>
      <p className="auth-links">
        <button type="button" className="link-btn" onClick={onForgot}>Forgot your password?</button>
        <button type="button" className="link-btn" onClick={onSignUp}>Create an account</button>
      </p>
    </AuthPage>
  );
}

export function Forgot({ account, onBack }: { account: AccountService; onBack: () => void }) {
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+$/.test(email.trim())) return setFieldError("Enter the email address you signed up with.");
    setFieldError(undefined);
    // The answer is the same whether or not an account uses the address; only a failure to send shows an error.
    if (await run(() => account.sendPasswordReset(email))) setSent(true);
  };

  return (
    <AuthPage title="Reset your password">
      {sent ? (
        <p className="notice" role="status">If an account uses that email, a reset link is on its way. After you set a new password, sign in and enter your recovery code.</p>
      ) : (
        <form onSubmit={submit} noValidate>
          <div className="stack">
            <Field label="Email" error={fieldError}>
              {(p) => <input {...p} type="email" name="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />}
            </Field>
            <ErrorNote message={error} />
            <button className="btn btn-primary" disabled={busy}>{busy ? "Sending" : "Send reset link"}</button>
          </div>
        </form>
      )}
      <p className="auth-links">
        <button type="button" className="link-btn" onClick={onBack}>Back to sign in</button>
      </p>
    </AuthPage>
  );
}
