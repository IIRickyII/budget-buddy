import { useEffect, useState } from "react";

/** True in the GitHub Pages build, which has accounts. A build-time constant, so the local build drops the account code. */
export const CLOUD = import.meta.env.VITE_RUNTIME === "browser";

export const ROUTES: readonly { path: string; label: string }[] = [
  { path: "/", label: "This month" },
  { path: "/plan", label: "Plan" },
  { path: "/transactions", label: "Transactions" },
  { path: "/setup", label: "Income, bills and goals" },
  { path: "/settings", label: "Settings" },
  ...(CLOUD ? [{ path: "/account", label: "Account" }] : []),
];

function current(): string {
  const p = window.location.hash.replace(/^#/, "") || "/";
  return ROUTES.some((r) => r.path === p) ? p : "/";
}

export function useRoute(): string {
  const [path, setPath] = useState(current);
  useEffect(() => {
    const on = () => setPath(current());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return path;
}
