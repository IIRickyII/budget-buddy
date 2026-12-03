import type { AccountService } from "../cloud/account.ts";
import { ErrorNote } from "../components/ui.tsx";
import { AuthPage, useAction } from "./parts.tsx";

export function ImportOffer({ account }: { account: AccountService }) {
  const { busy, error, run } = useAction();
  return (
    <AuthPage title="Add your saved budget?" intro="This browser has a budget saved before accounts. Add it to your account?">
      <p>If you add it, it is encrypted and saved to your account. Either way, the old copy is removed from this browser.</p>
      <ErrorNote message={error} />
      <div className="btn-row">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(() => account.answerImport(true))}>Add it to my account</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(() => account.answerImport(false))}>Start with an empty budget</button>
      </div>
    </AuthPage>
  );
}
