import { Component, StrictMode } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/schibsted-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";
import { App } from "./App.tsx";
import { AppProvider } from "./app-state.tsx";
import { errorText } from "./api.ts";

// A page left open while a new version is published can't load the old version's code-split files any more.
// Reload into the new version (local changes are already saved on the device), at most once every half a minute.
addEventListener("vite:preloadError", (event) => {
  const last = Number(sessionStorage.getItem("reloaded-for-update") ?? 0);
  if (Date.now() - last < 30_000) return;
  event.preventDefault();
  sessionStorage.setItem("reloaded-for-update", String(Date.now()));
  location.reload();
});

const root = createRoot(document.getElementById("root")!);

function Notice({ text, alert = false }: { text: string; alert?: boolean }) {
  return (
    <main className="boot">
      <p className="wordmark">Budget Buddy</p>
      <p className={alert ? "notice notice-warn" : "muted"} role={alert ? "alert" : undefined}>{text}</p>
    </main>
  );
}

/** Shows a way out instead of a blank page when something fails while drawing the app. */
class CrashNotice extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.error(err);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="boot">
        <p className="wordmark">Budget Buddy</p>
        <p className="notice notice-warn" role="alert">Something went wrong showing this page. Reload to try again.</p>
        <p>
          <button type="button" className="btn btn-primary" onClick={() => location.reload()}>Reload</button>
        </p>
      </main>
    );
  }
}

// The GitHub Pages build has no server: each person signs in, and Budget Buddy's server starts inside this page once their budget is unlocked.
if (import.meta.env.VITE_RUNTIME === "browser") {
  if (window.top !== window.self) {
    // GitHub Pages can't send a frame-ancestors header, so the page refuses to run inside another site's frame.
    root.render(<Notice alert text="For your safety, Budget Buddy doesn't run inside another page. Open it directly in its own browser tab." />);
  } else {
    root.render(<Notice text="Loading" />);
    try {
      const [{ firebaseSettings, createAccount }, { holdTab }, { AccountGate }] = await Promise.all([
        import("./cloud/session.ts"),
        import("./browser/server.ts"),
        import("./account/AccountGate.tsx"),
      ]);
      const settings = firebaseSettings();
      if (!settings) {
        root.render(<Notice text="This copy of Budget Buddy isn't connected to an account service yet. The README explains the Firebase setup." />);
      } else {
        await holdTab(() => root.render(<Notice text="Budget Buddy is open in another tab. Close that tab and this one opens your budget." />));
        const account = createAccount(settings);
        account.start();
        root.render(
          <StrictMode>
            <CrashNotice>
              <AccountGate account={account} />
            </CrashNotice>
          </StrictMode>,
        );
      }
    } catch (err) {
      root.render(<Notice alert text={`Budget Buddy could not start in this browser: ${errorText(err)}`} />);
      throw err;
    }
  }
} else {
  root.render(
    <StrictMode>
      <CrashNotice>
        <AppProvider>
          <App />
        </AppProvider>
      </CrashNotice>
    </StrictMode>,
  );
}
