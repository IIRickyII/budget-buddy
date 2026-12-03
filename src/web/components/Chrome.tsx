import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ROUTES } from "../route.ts";
import { useApp } from "../app-state.tsx";
import { BuddyDrawer } from "./BuddyDrawer.tsx";
import { Toasts } from "./ui.tsx";

// Sync status and the conflict dialog exist only in the account build.
const SyncBadge = import.meta.env.VITE_RUNTIME === "browser" ? lazy(() => import("../account/SyncBadge.tsx").then((m) => ({ default: m.SyncBadge }))) : null;
const ConflictDialog = import.meta.env.VITE_RUNTIME === "browser" ? lazy(() => import("../account/ConflictDialog.tsx").then((m) => ({ default: m.ConflictDialog }))) : null;

function ClaudeStatus() {
  const { state } = useApp();
  if (!state) return null;
  const { connected, source } = state.claude;
  return (
    <div className="claude-status">
      <span className={connected ? "dot dot-good" : "dot"} aria-hidden="true" />
      <div>
        <p>{connected ? "Claude is connected" : "Claude is not connected"}</p>
        <p className="small muted">
          {connected ? (source === "env" ? "Key from an environment variable" : state.mode === "cloud" ? "Key saved in your account" : "Key saved on this computer") : <a href="#/settings">Add an API key in Settings</a>}
        </p>
      </div>
    </div>
  );
}

/** Sidebar, top bar, drawer and toasts around the page. `nav` is hidden during onboarding. */
export function Chrome({ route, nav, children }: { route: string; nav: boolean; children: ReactNode }) {
  const { buddyOpen, setBuddyOpen } = useApp();
  const [menu, setMenu] = useState(false);
  const [choice, setChoice] = useState(0);
  const askRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setMenu(false);
    mainRef.current?.scrollTo?.(0, 0);
    window.scrollTo(0, 0);
  }, [route]);

  return (
    <>
      <div className="shell" inert={buddyOpen}>
        <a className="skip-link" href="#main">Skip to content</a>
        {nav ? (
          <aside className={menu ? "sidebar is-open" : "sidebar"}>
            <a className="wordmark" href="#/">Budget Buddy</a>
            <nav aria-label="Main">
              <ul>
                {ROUTES.map((r) => (
                  <li key={r.path}>
                    <a href={`#${r.path}`} aria-current={r.path === route ? "page" : undefined}>{r.label}</a>
                  </li>
                ))}
              </ul>
            </nav>
            <ClaudeStatus />
            {SyncBadge ? (
              <Suspense fallback={null}>
                <SyncBadge onChoose={() => setChoice((n) => n + 1)} />
              </Suspense>
            ) : null}
          </aside>
        ) : null}
        {nav && menu ? <button className="scrim" aria-label="Close menu" onClick={() => setMenu(false)} /> : null}
        <div className="content">
          <header className="topbar">
            {nav ? (
              <button type="button" className="btn btn-secondary menu-btn" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
                Menu
              </button>
            ) : null}
            <a className={nav ? "wordmark topbar-mark" : "wordmark"} href="#/">Budget Buddy</a>
            <button ref={askRef} type="button" className="btn btn-secondary ask-btn" onClick={() => setBuddyOpen(true)}>
              Ask Buddy
            </button>
          </header>
          <main id="main" ref={mainRef} tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>
      {ConflictDialog ? (
        <Suspense fallback={null}>
          <ConflictDialog reopen={choice} />
        </Suspense>
      ) : null}
      <BuddyDrawer />
      <Toasts />
    </>
  );
}
