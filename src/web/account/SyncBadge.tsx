import { useEffect, useState } from "react";
import { useAccount, useSyncStatus } from "../cloud/session.ts";

function ago(at: number | null, now: number): string {
  if (!at) return "";
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 45) return "just now";
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (seconds < 3600) return rtf.format(-Math.max(1, Math.round(seconds / 60)), "minute");
  if (seconds < 86400) return rtf.format(-Math.round(seconds / 3600), "hour");
  return rtf.format(-Math.round(seconds / 86400), "day");
}

/** Sidebar line: whether the budget has reached the account. */
export function SyncBadge({ onChoose }: { onChoose: () => void }) {
  const status = useSyncStatus(useAccount());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const when = status.state === "synced" ? ago(status.at, now) : "";
  const dot = status.state === "synced" ? "dot dot-good" : status.state === "conflict" ? "dot dot-warn" : "dot";
  return (
    <div className="claude-status sync-badge">
      <span className={dot} aria-hidden="true" />
      <div role="status">
        {status.state === "synced" ? (
          <>
            <p>Saved to your account</p>
            {when ? <p className="small muted">{when}</p> : null}
          </>
        ) : status.state === "saving" ? (
          <p>Saving…</p>
        ) : status.state === "offline" ? (
          <p>Offline: changes stay on this device and sync when you're back online</p>
        ) : (
          <button type="button" className="link-btn" onClick={onChoose}>Needs your choice</button>
        )}
      </div>
    </div>
  );
}
