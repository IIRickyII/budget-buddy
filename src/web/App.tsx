import { lazy, Suspense } from "react";
import { useApp } from "./app-state.tsx";
import { Chrome } from "./components/Chrome.tsx";
import { useRoute } from "./route.ts";
import { Dashboard } from "./pages/Dashboard.tsx";
import { Onboarding } from "./pages/Onboarding.tsx";
import { PlanPage } from "./pages/Plan.tsx";
import { SettingsPage } from "./pages/Settings.tsx";
import { SetupPage } from "./pages/Setup.tsx";
import { TransactionsPage } from "./pages/Transactions.tsx";

// Only the account build loads the account page (and with it the Firebase code).
const AccountPage = import.meta.env.VITE_RUNTIME === "browser" ? lazy(() => import("./account/AccountPage.tsx").then((m) => ({ default: m.AccountPage }))) : null;

export function App() {
  const { state, loadError } = useApp();
  const route = useRoute();
  if (!state) {
    return (
      <main className="boot">
        <p className="wordmark">Budget Buddy</p>
        {loadError ? <p className="notice notice-warn" role="alert">Budget Buddy cannot reach its server: {loadError}</p> : <p className="muted">Loading</p>}
      </main>
    );
  }
  if (!state.settings.onboarded) {
    return (
      <Chrome route="/onboarding" nav={false}>
        <Onboarding />
      </Chrome>
    );
  }
  return (
    <Chrome route={route} nav>
      {route === "/plan" ? <PlanPage /> : route === "/transactions" ? <TransactionsPage /> : route === "/setup" ? <SetupPage /> : route === "/settings" ? <SettingsPage /> : route === "/account" && AccountPage ? (
          <Suspense fallback={<p className="muted">Loading</p>}>
            <AccountPage />
          </Suspense>
        ) : <Dashboard />}
    </Chrome>
  );
}
