import { useState } from "react";
import { UnsyncedChanges } from "../cloud/account.ts";
import type { AccountService } from "../cloud/account.ts";
import { ErrorNote } from "../components/ui.tsx";
import { messageOf } from "./parts.tsx";

/** Sign out from a screen before the budget opens. Refuses while this device holds changes that never reached the account, until the person confirms. */
export function SignOutLink({ account }: { account: AccountService }) {
  const [error, setError] = useState<string | null>(null);
  const [unsynced, setUnsynced] = useState(false);
  const out = async (force: boolean) => {
    setError(null);
    try {
      await account.signOut({ force });
    } catch (err) {
      if (err instanceof UnsyncedChanges) setUnsynced(true);
      setError(messageOf(err));
    }
  };
  return (
    <>
      <ErrorNote message={error} />
      <p className="auth-links">
        <button type="button" className="link-btn" onClick={() => void out(false)}>Sign out</button>
        {unsynced ? <button type="button" className="link-btn" onClick={() => void out(true)}>Sign out and lose those changes</button> : null}
      </p>
    </>
  );
}
