import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/schibsted-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./styles.css";
import { App } from "./App.tsx";
import { AppProvider } from "./app-state.tsx";
import { errorText, setTransport } from "./api.ts";

const root = createRoot(document.getElementById("root")!);

function Notice({ text, alert = false }: { text: string; alert?: boolean }) {
  return (
    <main className="boot">
      <p className="wordmark">Budget Buddy</p>
      <p className={alert ? "notice notice-warn" : "muted"} role={alert ? "alert" : undefined}>{text}</p>
    </main>
  );
}

// The GitHub Pages build has no server: start Budget Buddy's server inside this page.
if (import.meta.env.VITE_RUNTIME === "browser") {
  root.render(<Notice text="Loading" />);
  try {
    const { startBrowserServer } = await import("./browser/server.ts");
    setTransport(await startBrowserServer(() => root.render(<Notice text="Budget Buddy is open in another tab. Close that tab and this one opens your budget." />)));
  } catch (err) {
    root.render(<Notice alert text={`Budget Buddy could not open its database in this browser: ${errorText(err)}`} />);
    throw err;
  }
}

root.render(
  <StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </StrictMode>,
);
