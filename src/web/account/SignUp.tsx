import { useState } from "react";
import { checkNewPassword } from "../cloud/account.ts";
import type { AccountService } from "../cloud/account.ts";
import { ErrorNote, Field } from "../components/ui.tsx";
import { AuthPage, messageOf, PasswordField, useAction } from "./parts.tsx";

export function SignUp({ account, onSignIn }: { account: AccountService; onSignIn: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldError, setFieldError] = useState<{ email?: string; password?: string; confirm?: string }>({});
  const { busy, error, run } = useAction();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof fieldError = {};
    if (!/^\S+@\S+$/.test(email.trim())) next.email = "Enter a valid email address.";
    try {
      checkNewPassword(password, email.trim());
    } catch (err) {
      next.password = messageOf(err);
    }
    if (!next.password && confirm !== password) next.confirm = "The two passwords don't match.";
    setFieldError(next);
    if (next.email || next.password || next.confirm) return;
    await run(() => account.signUp({ displayName: name, email, password }));
  };

  return (
    <AuthPage title="Create an account" intro="Your budget is encrypted on this device and saved to your account, so it follows you to any device you sign in on.">
      <form onSubmit={submit} noValidate>
        <div className="stack">
          <Field label="Name (optional)">
            {(p) => <input {...p} name="name" autoComplete="name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoFocus />}
          </Field>
          <Field label="Email" error={fieldError.email}>
            {(p) => <input {...p} type="email" name="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
          </Field>
          <PasswordField
            label="Password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            hint="At least 12 characters. A few unrelated words make a strong, memorable password."
            error={fieldError.password}
          />
          <PasswordField label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" error={fieldError.confirm} toggle={false} />
          <p className="small muted">This password also unlocks your encrypted budget.</p>
          <ErrorNote message={error} />
          <button className="btn btn-primary" disabled={busy}>{busy ? "Creating your account" : "Create account"}</button>
        </div>
      </form>
      <p className="auth-links">
        <button type="button" className="link-btn" onClick={onSignIn}>I already have an account</button>
      </p>
    </AuthPage>
  );
}
