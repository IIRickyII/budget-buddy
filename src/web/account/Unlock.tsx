import { useState } from "react";
import type { AccountService } from "../cloud/account.ts";
import { ErrorNote } from "../components/ui.tsx";
import { AuthPage, PasswordField, useAction } from "./parts.tsx";
import { SignOutLink } from "./SignOutLink.tsx";

export function Unlock({ account, email }: { account: AccountService; email: string }) {
  const [password, setPassword] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const { busy, error, run } = useAction();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return setFieldError("Enter your password.");
    setFieldError(undefined);
    await run(() => account.unlock(password));
  };

  return (
    <AuthPage title="Unlock your budget" intro={`Signed in as ${email}. Enter your password to unlock your budget on this device.`}>
      <form onSubmit={submit} noValidate>
        <div className="stack">
          <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="current-password" error={fieldError} />
          <ErrorNote message={error} />
          <button className="btn btn-primary" disabled={busy}>{busy ? "Unlocking" : "Unlock budget"}</button>
        </div>
      </form>
      <SignOutLink account={account} />
    </AuthPage>
  );
}
