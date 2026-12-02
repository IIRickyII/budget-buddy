import { useEffect, useState } from "react";
import type { AiPlan } from "../../shared/api.ts";
import type { PlanProposal } from "../../shared/types.ts";
import { api, errorText, tool } from "../api.ts";
import { useApp, useData, useMoney } from "../app-state.tsx";
import { applyClaudePlan, PlanReview } from "../components/PlanReview.tsx";
import type { Draft } from "../components/PlanReview.tsx";
import { BillForm, GoalForm } from "../components/SetupForms.tsx";
import { ErrorNote, Field } from "../components/ui.tsx";
import { amountText, parseAmount } from "../util.ts";
import type { AppState } from "../../shared/api.ts";

const STEPS = ["Money basics", "Bills", "Goals", "Your plan"];
const COMMON = ["USD", "EUR", "GBP", "INR", "CAD", "AUD", "JPY", "SGD", "AED"];
const BILL_SUGGESTIONS = [
  { name: "Rent", category: "Housing" },
  { name: "Electricity", category: "Utilities" },
  { name: "Internet", category: "Phone & internet" },
  { name: "Phone", category: "Phone & internet" },
  { name: "Insurance", category: "Insurance" },
  { name: "Streaming", category: "Subscriptions" },
  { name: "Loan EMI", category: "Loan & card payments" },
];
const GOAL_SUGGESTIONS = [
  { name: "Emergency fund", hint: "About 3 months of expenses." },
  { name: "Trip", hint: "" },
  { name: "New laptop", hint: "" },
];

interface IncomeRow {
  id?: number;
  name: string;
  amount: string;
}

function Basics({ onDone }: { onDone: () => void }) {
  const { state, setState, bump } = useApp();
  const { data: setup } = useData(() => tool("get_setup", {}), []);
  const [currency, setCurrency] = useState(state?.settings.currency || "USD");
  const [locale, setLocale] = useState(state?.settings.locale || navigator.language);
  const [rows, setRows] = useState<IncomeRow[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState<number[]>([]);
  const all = Intl.supportedValuesOf("currency");
  const others = all.filter((c) => !COMMON.includes(c));

  useEffect(() => {
    if (setup && rows === null) {
      const existing = setup.incomes.map((i) => ({ id: i.id, name: i.name, amount: amountText(i.amount) }));
      setRows(existing.length ? existing : [{ name: "", amount: "" }]);
    }
  }, [setup, rows]);

  const update = (i: number, patch: Partial<IncomeRow>) => setRows((cur) => (cur ?? []).map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const next = async (e: React.FormEvent) => {
    e.preventDefault();
    const list = rows ?? [];
    const errs: Record<string, string> = {};
    try {
      if (Intl.getCanonicalLocales(locale).length === 0) throw new Error();
    } catch {
      errs.locale = "Write a language tag such as en-US or en-IN.";
    }
    list.forEach((r, i) => {
      const a = parseAmount(r.amount);
      if (!r.name.trim()) errs[`name${i}`] = "Write where the money comes from, such as Salary.";
      if (a === null || a < 0) errs[`amount${i}`] = "Write the monthly take-home amount, such as 3200.";
    });
    if (list.length === 0) errs.rows = "Add at least one income source.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFailure(null);
    try {
      setState(await api<AppState>("PUT", "/api/settings", { currency, locale }));
      for (const id of removed) await tool("delete_setup_item", { kind: "income", id });
      setRemoved([]);
      for (const r of list) await tool("save_income", { id: r.id, name: r.name.trim(), amount: parseAmount(r.amount) ?? 0 });
      setRows(null);
      bump();
      onDone();
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={next} noValidate>
      <h2>Money basics</h2>
      <div className="form-grid">
        <Field label="Currency">
          {(p) => (
            <select {...p} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <optgroup label="Common">{COMMON.map((c) => <option key={c}>{c}</option>)}</optgroup>
              <optgroup label="All currencies">{others.map((c) => <option key={c}>{c}</option>)}</optgroup>
            </select>
          )}
        </Field>
        <Field label="Number and date format" hint="A language tag, such as en-US." error={errors.locale}>
          {(p) => <input {...p} value={locale} onChange={(e) => setLocale(e.target.value)} autoComplete="off" />}
        </Field>
      </div>
      <h3>Income sources</h3>
      <p className="muted">Monthly take-home, after tax. Add every source.</p>
      <ErrorNote message={errors.rows ?? null} />
      {(rows ?? []).map((r, i) => (
        <div className="row-form" key={r.id ?? `n${i}`}>
          <Field label="Name" error={errors[`name${i}`]}>{(p) => <input {...p} value={r.name} onChange={(e) => update(i, { name: e.target.value })} maxLength={60} autoComplete="off" />}</Field>
          <Field label="Monthly take-home" error={errors[`amount${i}`]}>{(p) => <input {...p} className="mono" inputMode="decimal" value={r.amount} onChange={(e) => update(i, { amount: e.target.value })} autoComplete="off" />}</Field>
          <div className="row-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                if (r.id) setRemoved((cur) => [...cur, r.id!]);
                setRows((cur) => (cur ?? []).filter((_, j) => j !== i));
              }}
            >
              Remove {r.name || "source"}
            </button>
          </div>
        </div>
      ))}
      <p><button type="button" className="btn btn-secondary" onClick={() => setRows((cur) => [...(cur ?? []), { name: "", amount: "" }])}>Add another income source</button></p>
      <ErrorNote message={failure} />
      <div className="step-nav"><span /><button className="btn btn-primary" disabled={busy || rows === null}>Next: bills</button></div>
    </form>
  );
}

function Bills({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const fmt = useMoney();
  const { data: setup } = useData(() => tool("get_setup", {}), []);
  const [pick, setPick] = useState<{ name: string; category: string; n: number } | null>(null);
  if (!setup) return <p className="muted">Loading</p>;
  return (
    <div>
      <h2>Bills</h2>
      <p className="muted">Recurring monthly bills. The planner funds these first.</p>
      {setup.bills.length ? (
        <ul className="plain-list">{setup.bills.map((b) => <li key={b.id}><strong>{b.name}</strong>, <span className="mono">{fmt(b.amount)}</span> on day {b.dueDay}, {b.category}</li>)}</ul>
      ) : null}
      <p className="small">Quick add</p>
      <div className="chip-row">
        {BILL_SUGGESTIONS.map((s) => (
          <button key={s.name} type="button" className="btn btn-secondary" onClick={() => setPick({ ...s, n: Date.now() })}>{s.name}</button>
        ))}
      </div>
      <BillForm key={pick?.n ?? 0} categories={setup.categories} initial={pick ?? undefined} />
      {setup.bills.length ? (
        <>
          <h3>Edit or delete</h3>
          {setup.bills.map((b) => <BillForm key={`${b.id}-${b.amount}-${b.dueDay}-${b.categoryId}-${b.name}`} bill={b} categories={setup.categories} />)}
        </>
      ) : null}
      <div className="step-nav">
        <button type="button" className="btn btn-secondary" onClick={onBack}>Back</button>
        <button type="button" className="btn btn-primary" onClick={onDone}>Next: goals</button>
      </div>
    </div>
  );
}

function Goals({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const { data: setup } = useData(() => tool("get_setup", {}), []);
  const [pick, setPick] = useState<{ name: string; hint: string; n: number } | null>(null);
  if (!setup) return <p className="muted">Loading</p>;
  return (
    <div>
      <h2>Goals</h2>
      <p className="muted">Things you are saving for. A goal gets its own savings category.</p>
      <p className="small">Suggestions</p>
      <div className="chip-row">
        {GOAL_SUGGESTIONS.map((s) => (
          <button key={s.name} type="button" className="btn btn-secondary" onClick={() => setPick({ ...s, n: Date.now() })}>{s.name}</button>
        ))}
      </div>
      {pick?.hint ? <p className="small">{pick.name}: {pick.hint}</p> : null}
      <GoalForm key={pick?.n ?? 0} initialName={pick?.name} />
      {setup.goals.length ? (
        <>
          <h3>Your goals</h3>
          {setup.goals.map((g) => <GoalForm key={`${g.id}-${g.target}-${g.name}-${g.targetMonth}-${g.startingAmount}`} goal={g} />)}
        </>
      ) : null}
      <div className="step-nav">
        <button type="button" className="btn btn-secondary" onClick={onBack}>Back</button>
        <button type="button" className="btn btn-primary" onClick={onDone}>Next: your plan</button>
      </div>
    </div>
  );
}

function PlanStep({ onBack }: { onBack: () => void }) {
  const { state, month, bump, setState } = useApp();
  const fmt = useMoney();
  const [claudeDraft, setClaudeDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<"" | "claude" | "apply">("");
  const [failure, setFailure] = useState<string | null>(null);
  const { data: proposal, error } = useData<PlanProposal>(() => tool("plan_month", { month, apply: false }), [month]);

  const useClaude = async () => {
    setBusy("claude");
    setFailure(null);
    try {
      const plan = await api<AiPlan>("POST", "/api/claude/plan", { month });
      setClaudeDraft({ kind: "claude", month: plan.month, income: plan.income, lines: plan.lines, warnings: plan.warnings, rationale: plan.rationale, tips: plan.tips });
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy("");
    }
  };

  const finish = async () => {
    setBusy("apply");
    setFailure(null);
    try {
      if (claudeDraft) await applyClaudePlan(claudeDraft);
      else await tool("plan_month", { month, apply: true });
      setState(await api<AppState>("PUT", "/api/settings", { onboarded: true }));
      bump();
      window.location.hash = "#/";
    } catch (e) {
      setFailure(errorText(e));
      setBusy("");
    }
  };

  const draft: Draft | null = claudeDraft ?? (proposal ? { kind: "planner", month: proposal.month, income: proposal.income, lines: proposal.lines, warnings: proposal.warnings } : null);
  return (
    <div>
      <h2>Your plan</h2>
      <p className="muted">
        A draft for this month from your income, bills and goals. {proposal ? <>Income <span className="mono">{fmt(proposal.income)}</span>.</> : null}
      </p>
      <ErrorNote message={error ?? failure} />
      {draft ? <PlanReview draft={draft} /> : error ? null : <p className="muted">Drafting</p>}
      {claudeDraft ? (
        <p><button type="button" className="btn btn-secondary" onClick={() => setClaudeDraft(null)}>Show the planner's draft instead</button></p>
      ) : state?.claude.connected ? (
        <p><button type="button" className="btn btn-secondary" disabled={busy !== ""} onClick={useClaude}>{busy === "claude" ? "Asking Claude" : "Ask Claude to plan it"}</button></p>
      ) : null}
      <div className="step-nav">
        <button type="button" className="btn btn-secondary" onClick={onBack}>Back</button>
        <button type="button" className="btn btn-primary" disabled={!draft || busy !== ""} onClick={finish}>{claudeDraft ? "Use Claude's plan" : "Use this plan"}</button>
      </div>
    </div>
  );
}

export function Onboarding() {
  const [step, setStep] = useState(0);
  return (
    <div className="onboarding">
      <h1>Set up Budget Buddy</h1>
      <ol className="stepper" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} className={i < step ? "is-done" : undefined}>
            <span className="mono">{i + 1}</span> {s}
          </li>
        ))}
      </ol>
      {step === 0 ? <Basics onDone={() => setStep(1)} /> : step === 1 ? <Bills onBack={() => setStep(0)} onDone={() => setStep(2)} /> : step === 2 ? <Goals onBack={() => setStep(1)} onDone={() => setStep(3)} /> : <PlanStep onBack={() => setStep(2)} />}
    </div>
  );
}
