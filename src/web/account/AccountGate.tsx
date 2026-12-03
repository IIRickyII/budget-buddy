import { useEffect, useRef, useState } from "react";
import { App } from "../App.tsx";
import { AppProvider } from "../app-state.tsx";
import type { AccountService } from "../cloud/account.ts";
import { AccountContext, startCloudApp, usePhase } from "../cloud/session.ts";
import { ImportOffer } from "./ImportOffer.tsx";
import { messageOf } from "./parts.tsx";
import { Recover } from "./Recover.tsx";
import { RecoveryCode } from "./RecoveryCode.tsx";
import { Forgot, SignIn } from "./SignIn.tsx";
import { SignUp } from "./SignUp.tsx";
import { Unlock } from "./Unlock.tsx";

function Notice({ text, alert = false }: { text: string; alert?: boolean }) {
  return (
    <main className="boot">
      <p className="wordmark">Budget Buddy</p>
      <p className={alert ? "notice notice-warn" : "muted"} role={alert ? "alert" : undefined}>{text}</p>
    </main>
  );
}

type Signed = "in" | "up" | "forgot";

/** Shows the screen for the account's phase, and the app itself once the budget is unlocked. */
export function AccountGate({ account }: { account: AccountService }) {
  const phase = usePhase(account);
  const [signed, setSigned] = useState<Signed>("in");
  const [appUp, setAppUp] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  // Set once the in-page server was started for this person; it can only be torn down by reloading the page.
  const started = useRef(false);

  const ready = phase.kind === "ready";
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    startCloudApp(account).then(
      () => setAppUp(true),
      (err) => setStartError(messageOf(err)),
    );
  }, [ready, account]);

  const sessionEnded = started.current && (phase.kind === "signed-out" || phase.kind === "needs-unlock" || phase.kind === "needs-recovery");
  useEffect(() => {
    if (sessionEnded) location.reload();
  }, [sessionEnded]);

  if (sessionEnded) return <Notice text="Signing out" />;
  switch (phase.kind) {
    case "loading":
      return <Notice text="Loading" />;
    case "signed-out":
      return signed === "up" ? (
        <SignUp account={account} onSignIn={() => setSigned("in")} />
      ) : signed === "forgot" ? (
        <Forgot account={account} onBack={() => setSigned("in")} />
      ) : (
        <SignIn account={account} onSignUp={() => setSigned("up")} onForgot={() => setSigned("forgot")} />
      );
    case "needs-unlock":
      return <Unlock account={account} email={phase.email} />;
    case "needs-recovery":
      return <Recover account={account} email={phase.email} weakPassword={phase.weakPassword} />;
    case "recovery-code":
      return <RecoveryCode account={account} code={phase.code} reason={phase.reason} />;
    case "offer-import":
      return <ImportOffer account={account} />;
    case "ready":
      if (startError) return <Notice alert text={`Budget Buddy could not open your budget: ${startError}`} />;
      if (!appUp) return <Notice text="Opening your budget" />;
      return (
        <AccountContext.Provider value={account}>
          <AppProvider>
            <App />
          </AppProvider>
        </AccountContext.Provider>
      );
  }
}
