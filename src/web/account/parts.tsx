import { useState } from "react";
import type { ReactNode } from "react";
import { Field } from "../components/ui.tsx";

/** The message to show for a failed account call (the account service writes them for people). */
export function messageOf(err: unknown): string {
  return err instanceof Error && err.message ? err.message : "Something went wrong. Try again.";
}

/** A centred card for the screens before the app: sign in, unlock, recovery code. */
export function AuthPage({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <main className="auth">
      <p className="wordmark">Budget Buddy</p>
      <div className="auth-card">
        <h1>{title}</h1>
        {intro ? <p className="auth-intro">{intro}</p> : null}
        {children}
      </div>
    </main>
  );
}

/** Runs one async action, tracking whether it is running and what went wrong. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (err) {
      setError(messageOf(err));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

interface PasswordFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  hint?: string;
  error?: string;
  /** Show the show/hide toggle (default true). */
  toggle?: boolean;
}

/** A password input with a show/hide button. */
export function PasswordField({ label, value, onChange, autoComplete, hint, error, toggle = true }: PasswordFieldProps) {
  const [shown, setShown] = useState(false);
  return (
    <Field label={label} hint={hint} error={error}>
      {(p) => (
        <div className="password-row">
          <input {...p} type={shown ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} spellCheck={false} autoCapitalize="none" />
          {toggle ? (
            <button type="button" className="btn btn-secondary" aria-pressed={shown} onClick={() => setShown((s) => !s)}>
              {shown ? "Hide" : "Show"}
            </button>
          ) : null}
        </div>
      )}
    </Field>
  );
}
