import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { AppState } from "../shared/api.ts";
import { formatMoney, toCents } from "../shared/money.ts";
import { api, errorText } from "./api.ts";

export interface Toast {
  id: number;
  text: string;
  kind: "ok" | "error";
}

interface Ctx {
  state: AppState | null;
  loadError: string | null;
  setState: (s: AppState) => void;
  dataVersion: number;
  /** Tell every page to refetch. */
  bump: () => void;
  month: string;
  setMonth: (m: string) => void;
  toasts: Toast[];
  toast: (text: string, kind?: Toast["kind"]) => void;
  dismissToast: (id: number) => void;
  buddyOpen: boolean;
  setBuddyOpen: (open: boolean) => void;
}

const AppContext = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [month, setMonth] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [buddyOpen, setBuddyOpen] = useState(false);
  const nextId = useRef(1);
  const version = useRef<string | null>(null);

  const bump = useCallback(() => setDataVersion((v) => v + 1), []);

  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback(
    (text: string, kind: Toast["kind"] = "ok") => {
      const id = nextId.current++;
      setToasts((t) => [...t, { id, text, kind }]);
      setTimeout(() => dismissToast(id), kind === "error" ? 8000 : 4000);
    },
    [dismissToast],
  );

  // Load the app state on start and whenever data changes.
  useEffect(() => {
    api<AppState>("GET", "/api/state")
      .then((s) => {
        setState(s);
        setLoadError(null);
        setMonth((m) => m || s.month);
      })
      .catch((e) => setLoadError(errorText(e)));
  }, [dataVersion]);

  // Another process (Claude Desktop through MCP) may change the data: poll while the tab is visible.
  useEffect(() => {
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const { version: v } = await api<{ version: string }>("GET", "/api/changes");
        if (version.current !== null && version.current !== v) bump();
        version.current = v;
      } catch {
        // the server may be restarting; try again next tick
      }
    };
    void check();
    const timer = setInterval(check, 4000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [bump]);

  const value = useMemo(
    () => ({ state, loadError, setState, dataVersion, bump, month, setMonth, toasts, toast, dismissToast, buddyOpen, setBuddyOpen }),
    [state, loadError, dataVersion, bump, month, toasts, toast, dismissToast, buddyOpen],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

/** Format an amount in major units with the user's currency and locale. */
export function useMoney(): (amount: number, whole?: boolean) => string {
  const { state } = useApp();
  const currency = state?.settings.currency ?? "USD";
  const locale = state?.settings.locale;
  return useCallback(
    (amount, whole) => {
      try {
        return formatMoney(toCents(amount), currency, { locale, whole });
      } catch {
        return `${currency} ${amount.toFixed(2)}`;
      }
    },
    [currency, locale],
  );
}

/** Run a loader now and again whenever data changes. Keeps the old data on screen while refetching. */
export function useData<T>(load: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null } {
  const { dataVersion } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    load().then(
      (d) => {
        if (live) {
          setData(d);
          setError(null);
        }
      },
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataVersion, ...deps]);
  return { data, error };
}
