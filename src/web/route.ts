import { useEffect, useState } from "react";

export const ROUTES = [
  { path: "/", label: "This month" },
  { path: "/plan", label: "Plan" },
  { path: "/transactions", label: "Transactions" },
  { path: "/setup", label: "Income, bills and goals" },
  { path: "/settings", label: "Settings" },
] as const;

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
