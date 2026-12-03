import { useState } from "react";
import type { AccountService } from "../cloud/account.ts";
import { ErrorNote } from "../components/ui.tsx";
import { AuthPage, useAction } from "./parts.tsx";

export function RecoveryCode({ account, code, reason }: { account: AccountService; code: string; reason: "new-account" | "new-code" | "fresh-start" }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const [needsCheck, setNeedsCheck] = useState(false);
  const { busy, error, run } = useAction();

  const copy = () =>
    navigator.clipboard.writeText(code).then(
      () => setCopied("yes"),
      () => setCopied("no"),
    );
  const download = () => {
    const text = `Budget Buddy recovery code\n\n${code}\n\nKeep this somewhere safe. If your password is ever reset, this code is the only way back into your saved budget.\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "budget-buddy-recovery-code.txt";
    a.click();
    URL.revokeObjectURL(url);
  };
  const next = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saved) return setNeedsCheck(true);
    await run(async () => {
      if (reason === "new-code") account.backToApp();
      else await account.confirmRecoveryCode();
    });
  };

  const title = reason === "new-code" ? "Your new recovery code" : "Save your recovery code";
  return (
    <AuthPage title={title}>
      {reason === "new-code" ? <p className="notice">Your old recovery code no longer works. Replace it with this one.</p> : null}
      {reason === "fresh-start" ? <p className="notice">Your old budget is deleted. This code belongs to your new, empty budget.</p> : null}
      <p className="recovery-code mono" aria-label="Your recovery code">
        {/* Lines break only between groups, so the code never splits inside one. */}
        {code.split("-").map((group, i, all) => (
          <span key={i}>{i < all.length - 1 ? `${group}-` : group}</span>
        ))}
      </p>
      <div className="btn-row">
        <button type="button" className="btn btn-secondary" onClick={() => void copy()}>Copy</button>
        <button type="button" className="btn btn-secondary" onClick={download}>Download as a text file</button>
      </div>
      <p className="small" role="status">{copied === "yes" ? "Copied." : copied === "no" ? "Copying did not work. Select the code and copy it." : ""}</p>
      <p>
        If you ever reset your password, this code is the only way back into your saved budget. Your budget is encrypted on your devices, so Budget Buddy can't see this code and can't recover it for you. Keep it somewhere safe, such as a password manager.
      </p>
      <form onSubmit={next} noValidate>
        <div className="stack">
          <div className="check-row">
            <input id="saved-code" type="checkbox" checked={saved} onChange={(e) => { setSaved(e.target.checked); setNeedsCheck(false); }} aria-describedby={needsCheck ? "saved-code-e" : undefined} aria-invalid={needsCheck ? true : undefined} />
            <label htmlFor="saved-code">I've saved my recovery code somewhere safe</label>
          </div>
          {needsCheck ? <p className="field-error" id="saved-code-e">Tick the box once you have saved the code.</p> : null}
          <ErrorNote message={error} />
          <button className="btn btn-primary" disabled={busy}>{busy ? "Continuing" : "Continue"}</button>
        </div>
      </form>
    </AuthPage>
  );
}
