import { useState } from "react";
import type { AppState, ClaudeStatus, IntegrationInfo } from "../../shared/api.ts";
import type { Memory } from "../../shared/types.ts";
import { api, download, errorText, failure, send, tool } from "../api.ts";
import { useApp, useData } from "../app-state.tsx";
import { ErrorNote, Field, PageHead } from "../components/ui.tsx";

const COMMON = ["USD", "EUR", "GBP", "INR", "CAD", "AUD", "JPY", "SGD", "AED"];

function CopyBlock({ text, label }: { text: string; label: string }) {
  const { toast } = useApp();
  return (
    <div className="copy-block">
      <pre tabIndex={0}>{text}</pre>
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copied."), () => toast("Copy did not work. Select the text and copy it.", "error"))}
      >
        Copy {label}
      </button>
    </div>
  );
}

function Basics() {
  const { state, setState, toast } = useApp();
  const [currency, setCurrency] = useState(state?.settings.currency ?? "USD");
  const [locale, setLocale] = useState(state?.settings.locale ?? navigator.language);
  const [error, setError] = useState<string | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const others = Intl.supportedValuesOf("currency").filter((c) => !COMMON.includes(c));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (Intl.getCanonicalLocales(locale).length === 0) throw new Error();
    } catch {
      return setError("Write a language tag such as en-US or en-IN.");
    }
    setError(undefined);
    try {
      setState(await api<AppState>("PUT", "/api/settings", { currency, locale }));
      toast("Settings saved.");
    } catch (err) {
      setFailure(errorText(err));
    }
  };
  return (
    <form onSubmit={save} noValidate>
      <div className="form-grid">
        <Field label="Currency">
          {(p) => (
            <select {...p} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <optgroup label="Common">{COMMON.map((c) => <option key={c}>{c}</option>)}</optgroup>
              <optgroup label="All currencies">{others.map((c) => <option key={c}>{c}</option>)}</optgroup>
            </select>
          )}
        </Field>
        <Field label="Number and date format" hint="A language tag, such as en-US." error={error}>{(p) => <input {...p} value={locale} onChange={(e) => setLocale(e.target.value)} autoComplete="off" />}</Field>
      </div>
      <ErrorNote message={failure} />
      <button className="btn btn-primary">Save settings</button>
    </form>
  );
}

function ClaudeSection() {
  const { state, setState, toast } = useApp();
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  if (!state) return null;
  const { connected, source } = state.claude;
  const cloud = state.mode === "cloud";
  const apply = (status: ClaudeStatus) => setState({ ...state, claude: status });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!key.trim()) return setError("Paste your Anthropic API key.");
    setError(undefined);
    setBusy(true);
    try {
      apply(await api<ClaudeStatus>("PUT", "/api/claude/key", { apiKey: key.trim() }));
      setKey("");
      toast("API key saved.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      apply(await api<ClaudeStatus>("DELETE", "/api/claude/key"));
      toast("API key removed.");
    } catch (err) {
      toast(errorText(err), "error");
    }
  };
  return (
    <>
      <p>
        <span className={connected ? "dot dot-good" : "dot"} aria-hidden="true" />{" "}
        {connected ? (source === "env" ? "Connected with a key from an environment variable." : `Connected with the key saved ${cloud ? "in your account" : "on this computer"}.`) : "Not connected."}
      </p>
      <form onSubmit={save} noValidate>
        <Field label="Anthropic API key" hint={cloud ? "Your key is encrypted on this device and saved to your account, so it works wherever you sign in." : "The key stays on this computer, in data/secrets.json."} error={error}>
          {(p) => <input {...p} type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} />}
        </Field>
        <div className="btn-row">
          <button className="btn btn-primary" disabled={busy}>{busy ? "Checking the key" : "Save API key"}</button>
          {source === "saved" ? <button type="button" className="btn btn-secondary" onClick={remove}>Remove key</button> : null}
        </div>
      </form>
      <h3>Which model does what</h3>
      <ul className="plain-list">
        <li>Chat: Sonnet 5.5, with Opus 5.5 as an advisor.</li>
        <li>Monthly plans: Opus 5.5.</li>
        <li>Quick jobs such as categorising and web research: Haiku 5.5.</li>
      </ul>
    </>
  );
}

function Integrations() {
  const { state } = useApp();
  if (state?.mode === "cloud") {
    return <p>This copy of Budget Buddy runs in your browser, so Buddy (the chat) is how Claude helps here. Claude Desktop and Claude Code connect to a copy running on your own computer; the README explains how, and a backup from this page moves your budget there.</p>;
  }
  return <LocalIntegrations />;
}

function LocalIntegrations() {
  const { bump, toast } = useApp();
  const { data, error } = useData(() => api<IntegrationInfo>("GET", "/api/integrations"), []);
  const [result, setResult] = useState<{ configPath: string } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const install = async () => {
    setFailure(null);
    try {
      const r = await api<{ configPath: string }>("POST", "/api/integrations/claude-desktop", {});
      setResult(r);
      bump();
      toast("Added to Claude Desktop.");
    } catch (e) {
      setFailure(errorText(e));
    }
  };
  return (
    <>
      <p>Claude can read your budget, log spending and plan months from Claude Desktop or Claude Code. Claude Desktop needs no API key.</p>
      <ErrorNote message={error ?? failure} />
      {data ? (
        <>
          <h3>Claude Desktop</h3>
          {data.desktop.installed ? (
            <p>Budget Buddy is in your Claude Desktop config. Restart Claude Desktop if it is open.</p>
          ) : data.desktop.appFound ? (
            <p><button type="button" className="btn btn-primary" onClick={install}>Add to Claude Desktop</button></p>
          ) : (
            <p className="muted">Claude Desktop was not found on this computer. Add the snippet below to claude_desktop_config.json by hand.</p>
          )}
          {result ? <p className="notice">Saved to <span className="mono">{result.configPath}</span>. Restart Claude Desktop to load it.</p> : null}
          <p className="small muted">Config file: <span className="mono">{data.desktop.configPath}</span></p>
          <CopyBlock text={data.desktop.snippet} label="snippet" />
          <h3>Claude Code</h3>
          <CopyBlock text={data.claudeCodeCommand} label="command" />
        </>
      ) : null}
    </>
  );
}

function MemorySection() {
  const { bump, toast } = useApp();
  const { data, error } = useData(() => tool("list_memories", {}), []);
  const [fact, setFact] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fact.trim()) return setFieldError("Write something for Buddy to remember.");
    setFieldError(undefined);
    setBusy(true);
    try {
      await tool("remember", { fact: fact.trim() });
      setFact("");
      bump();
      toast("Buddy will remember that.");
    } catch (err) {
      setFieldError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const forget = async (m: Memory) => {
    try {
      await tool("forget", { id: m.id });
      bump();
      toast("Forgotten.");
    } catch (err) {
      toast(errorText(err), "error");
    }
  };
  return (
    <>
      <ErrorNote message={error} />
      {data && data.length === 0 ? (
        <p className="muted">Nothing yet. Tell Buddy things like "I get paid on the 1st" and it will remember them.</p>
      ) : null}
      {data && data.length > 0 ? (
        <ul className="plain-list">
          {data.map((m) => (
            <li key={m.id}>
              {m.text}{" "}
              <button type="button" className="btn btn-secondary" aria-label={`Forget: ${m.text}`} onClick={() => void forget(m)}>Forget</button>
            </li>
          ))}
        </ul>
      ) : null}
      <form onSubmit={add} noValidate>
        <Field label="Add something for Buddy to remember" error={fieldError}>
          {(p) => <input {...p} value={fact} maxLength={300} onChange={(e) => setFact(e.target.value)} autoComplete="off" />}
        </Field>
        <button className="btn btn-primary" disabled={busy}>Add memory</button>
      </form>
    </>
  );
}

function DataSection() {
  const { state, toast } = useApp();
  const cloud = state?.mode === "cloud";
  const [confirm, setConfirm] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const save = (url: string, name: string) => download(url, name).catch((e) => toast(errorText(e), "error"));
  const restore = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    setRestoring(true);
    try {
      const res = await send("/api/restore", { method: "POST", headers: { "Content-Type": "application/vnd.sqlite3" }, body: await file.arrayBuffer() });
      if (!res.ok) throw await failure(res);
      window.location.hash = "#/";
      window.location.reload();
    } catch (e) {
      setProblem(errorText(e));
      setRestoring(false);
    }
  };
  const erase = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("POST", "/api/reset", { confirm: "ERASE" });
      window.location.hash = "#/";
      window.location.reload();
    } catch (err) {
      setProblem(errorText(err));
    }
  };
  return (
    <>
      {cloud ? (
        <>
          <p>Your budget is saved to your account, encrypted, and syncs between your devices. You can still back it up: the file restores into any account and opens in the copy on your computer (as data/budget.db).</p>
          <p className="row-actions">
            <button type="button" className="btn btn-primary" onClick={() => save("/api/backup", `budget-buddy-${today}.db`)}>Back up</button>
            <button type="button" className="btn btn-secondary" onClick={() => save("/api/export", `budget-buddy-${today}.json`)}>Export as JSON</button>
          </p>
          <Field label="Restore from a backup" hint="Replaces the budget in your account, and on your other devices, with the backup file (.db).">
            {(p) => <input {...p} type="file" accept=".db,.sqlite,application/vnd.sqlite3" disabled={restoring} onChange={(e) => void restore(e.target.files?.[0])} />}
          </Field>
        </>
      ) : (
        <p><button type="button" className="btn btn-secondary" onClick={() => save("/api/export", `budget-buddy-${today}.json`)}>Export data</button></p>
      )}
      <ErrorNote message={problem} />
      <form onSubmit={erase}>
        <Field label="Type ERASE to confirm" hint={`This deletes every transaction, plan, memory and setting ${cloud ? "in your account, on every device" : "on this computer"}. ${cloud ? "Back up" : "Export"} first if you want a copy.`}>
          {(p) => <input {...p} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />}
        </Field>
        <button className="btn btn-danger-solid" disabled={confirm !== "ERASE"}>Erase all data</button>
      </form>
    </>
  );
}

export function SettingsPage() {
  const { state } = useApp();
  return (
    <>
      <PageHead title="Settings" />
      <section className="card" aria-labelledby="s-basics"><h2 id="s-basics">Currency and locale</h2><Basics /></section>
      <section className="card" aria-labelledby="s-claude"><h2 id="s-claude">Claude</h2><ClaudeSection /></section>
      <section className="card" aria-labelledby="s-mem"><h2 id="s-mem">What Buddy remembers</h2><MemorySection /></section>
      <section className="card" aria-labelledby="s-int"><h2 id="s-int">Use Budget Buddy inside Claude</h2><Integrations /></section>
      <section className="card" aria-labelledby="s-data"><h2 id="s-data">Your data</h2><DataSection /></section>
    </>
  );
}
