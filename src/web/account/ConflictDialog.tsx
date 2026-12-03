import { useEffect, useRef, useState } from "react";
import { useAccount, useSyncStatus } from "../cloud/session.ts";
import { ErrorNote } from "../components/ui.tsx";
import { messageOf } from "./parts.tsx";

/** Shown whenever the budget changed on another device while this one had unsynced changes. `reopen` changes when the person asks to see it again. */
export function ConflictDialog({ reopen }: { reopen: number }) {
  const account = useAccount();
  const status = useSyncStatus(account);
  const conflict = status.state === "conflict";
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState<"mine" | "theirs" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (conflict) setHidden(false);
    else setError(null);
  }, [conflict, reopen]);

  const open = conflict && !hidden;
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => panel.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHidden(true);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, [open]);

  if (!open || !account?.sync) return null;
  const sync = account.sync;
  const choose = async (which: "mine" | "theirs") => {
    setBusy(which);
    setError(null);
    try {
      await sync.resolve(which);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(null);
    }
  };
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>("button:not([disabled])")];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="modal-wrap" onKeyDown={trap}>
      <div className="modal-scrim" />
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="conflict-title" aria-describedby="conflict-text" tabIndex={-1} ref={panel}>
        <h2 id="conflict-title">Your budget changed on another device</h2>
        <div id="conflict-text">
          <p>Your budget was changed on another device while this one had changes that hadn't synced yet. Choose which version to keep.</p>
          <ul className="plain-list">
            <li><strong>Keep this device's version</strong> replaces the other version, including its changes.</li>
            <li><strong>Use the other device's version</strong> discards the changes made on this device that haven't synced.</li>
          </ul>
        </div>
        <ErrorNote message={error} />
        <div className="btn-row">
          <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={() => void choose("mine")}>Keep this device's version</button>
          <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={() => void choose("theirs")}>Use the other device's version</button>
        </div>
        <p className="small muted"><button type="button" className="link-btn" onClick={() => setHidden(true)}>Decide later</button></p>
      </div>
    </div>
  );
}
