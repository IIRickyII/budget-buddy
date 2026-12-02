import { useState } from "react";
import type { AiPlan } from "../../shared/api.ts";
import { addMonths, monthLabel } from "../../shared/dates.ts";
import { GROUPS } from "../../shared/types.ts";
import { api, errorText, tool } from "../api.ts";
import { useApp, useData, useMoney } from "../app-state.tsx";
import { applyClaudePlan, PlanReview } from "../components/PlanReview.tsx";
import type { Draft } from "../components/PlanReview.tsx";
import { ErrorNote, GROUP_LABEL, MonthSwitcher, PageHead, SplitMeter } from "../components/ui.tsx";
import { amountText, parseAmount } from "../util.ts";

const SOURCE = { auto: "the built-in planner", claude: "Claude", manual: "you" } as const;

/** An amount that saves when you leave the field or press Enter. */
function AmountInput({ label, value, onCommit }: { label: string; value: number; onCommit: (n: number) => Promise<void> }) {
  const { toast } = useApp();
  return (
    <input
      className="mono num amount-input"
      aria-label={label}
      inputMode="decimal"
      autoComplete="off"
      defaultValue={amountText(value)}
      key={value}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      onBlur={(e) => {
        const n = parseAmount(e.currentTarget.value);
        if (n === null || n < 0) {
          toast("Write an amount of zero or more.", "error");
          e.currentTarget.value = amountText(value);
        } else if (n !== value) void onCommit(n);
      }}
    />
  );
}

export function PlanPage() {
  const { month, state, bump, toast } = useApp();
  const fmt = useMoney();
  const locale = state?.settings.locale;
  const { data: ov, error } = useData(() => tool("get_budget_overview", { month }), [month]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [incomeText, setIncomeText] = useState("");

  const guard = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setFailure(null);
    try {
      await fn();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy("");
    }
  };

  const savePlanned = (categoryId: number, name: string) => async (amount: number) => {
    try {
      await tool("set_budgets", { month, budgets: [{ category: categoryId, amount }], source: "manual" });
      bump();
    } catch (e) {
      toast(`${name}: ${errorText(e)}`, "error");
      bump();
    }
  };

  const planner = () =>
    guard("planner", async () => {
      const p = await tool("plan_month", { month, apply: false });
      setDraft({ kind: "planner", month: p.month, income: p.income, lines: p.lines, warnings: p.warnings });
    });

  const claude = () =>
    guard("claude", async () => {
      const p = await api<AiPlan>("POST", "/api/claude/plan", { month, note: note.trim() || undefined });
      setDraft({ kind: "claude", month: p.month, income: p.income, lines: p.lines, warnings: p.warnings, rationale: p.rationale, tips: p.tips });
    });

  const apply = () =>
    guard("apply", async () => {
      if (!draft) return;
      if (draft.kind === "claude") await applyClaudePlan(draft);
      else await tool("plan_month", { month: draft.month, apply: true });
      setDraft(null);
      bump();
      toast(draft.kind === "claude" ? "Claude's plan is saved." : "The plan is saved.");
    });

  const copyLast = () =>
    guard("copy", async () => {
      const prev = await tool("get_budget_overview", { month: addMonths(month, -1) });
      const budgets = prev.categories.filter((c) => c.planned > 0).map((c) => ({ category: c.categoryId, amount: c.planned }));
      if (!budgets.length) throw new Error(`${monthLabel(addMonths(month, -1), locale)} has no plan to copy.`);
      await tool("set_budgets", { month, budgets, replace: true, source: "manual" });
      setDraft(null);
      bump();
      toast("Copied last month's plan.");
    });

  const saveIncome = (amount: number | null) =>
    guard("income", async () => {
      await tool("set_month_income", { month, amount });
      setIncomeText("");
      bump();
    });

  if (!ov) return (
    <>
      <PageHead title="Plan"><MonthSwitcher /></PageHead>
      <ErrorNote message={error} />
      {error ? null : <p className="muted">Loading</p>}
    </>
  );
  const income = ov.income.expected;
  const share = (g: (typeof GROUPS)[number]) => ov.groups[g].planned;
  return (
    <>
      <PageHead title="Plan"><MonthSwitcher /></PageHead>
      <ErrorNote message={error ?? failure} />
      <p className="muted">
        {ov.plan.source ? <>Last set by {SOURCE[ov.plan.source]}.</> : "No plan saved for this month yet."}
      </p>
      {ov.plan.note ? <p className="plan-note">{ov.plan.note}</p> : null}

      <section className="card" aria-labelledby="split-h">
        <h2 id="split-h">50/30/20 split</h2>
        <SplitMeter needs={share("needs")} wants={share("wants")} saving={share("savings") + share("debt")} income={income} />
      </section>

      <section className="card" aria-labelledby="income-h">
        <h2 id="income-h">Income</h2>
        <p>
          Expected <strong className="mono">{fmt(income)}</strong>
          {ov.income.override !== null ? <span className="muted"> (set for this month; sources add up to <span className="mono">{fmt(ov.income.fromSources)}</span>)</span> : <span className="muted"> (from your income sources)</span>}
        </p>
        <div className="inline-form">
          <div className="field">
            <label htmlFor="income-override">Income for this month</label>
            <input id="income-override" className="mono" inputMode="decimal" value={incomeText} onChange={(e) => setIncomeText(e.target.value)} autoComplete="off" />
          </div>
          <button type="button" className="btn btn-secondary" disabled={busy !== ""} onClick={() => {
            const n = parseAmount(incomeText);
            if (n === null || n < 0) return setFailure("Write this month's income, such as 3400.");
            void saveIncome(n);
          }}>Set income</button>
          {ov.income.override !== null ? <button type="button" className="btn btn-secondary" disabled={busy !== ""} onClick={() => void saveIncome(null)}>Reset to income sources</button> : null}
        </div>
        <p className={ov.unassigned < 0 ? "is-warn" : ""}>
          {ov.unassigned === 0 ? "Every unit has a job." : ov.unassigned > 0 ? <>Unassigned: <strong className="mono">{fmt(ov.unassigned)}</strong></> : <>Over-assigned by <strong className="mono">{fmt(-ov.unassigned)}</strong></>}
        </p>
      </section>

      <section className="card actions" aria-labelledby="actions-h">
        <h2 id="actions-h">Make a plan</h2>
        <div className="btn-row">
          <button type="button" className="btn btn-secondary" disabled={busy !== ""} onClick={planner}>{busy === "planner" ? "Drafting" : "Draft with the planner"}</button>
          <button type="button" className="btn btn-secondary" disabled={busy !== ""} onClick={copyLast}>Copy last month</button>
        </div>
        {state?.claude.connected ? (
          <div className="claude-plan">
            <div className="field">
              <label htmlFor="plan-note">Note for Claude (optional)</label>
              <textarea id="plan-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Example: I want to save more for the trip." />
            </div>
            <button type="button" className="btn btn-primary" disabled={busy !== ""} onClick={claude}>{busy === "claude" ? "Asking Claude" : "Plan with Claude"}</button>
          </div>
        ) : <p className="small muted">Claude can draft a plan too. <a href="#/settings">Add an API key in Settings</a>.</p>}
      </section>

      {draft ? (
        <section className="card review" aria-labelledby="review-h">
          <h2 id="review-h">{draft.kind === "claude" ? "Claude's plan" : "Planner's draft"} for {monthLabel(draft.month, locale)}</h2>
          <PlanReview draft={draft} />
          <div className="btn-row">
            <button type="button" className="btn btn-primary" disabled={busy !== ""} onClick={apply}>{draft.kind === "claude" ? "Apply Claude's plan" : "Apply plan"}</button>
            <button type="button" className="btn btn-secondary" onClick={() => setDraft(null)}>Discard draft</button>
          </div>
        </section>
      ) : null}

      {GROUPS.map((g) => {
        const lines = ov.categories.filter((c) => c.group === g && (!c.archived || c.planned > 0 || c.spent > 0));
        if (!lines.length) return null;
        const t = ov.groups[g];
        return (
          <section className="card" key={g} aria-labelledby={`pg-${g}`}>
            <div className="group-head">
              <h2 id={`pg-${g}`}>{GROUP_LABEL[g]}</h2>
              <p className="small"><span className="mono">{fmt(t.planned)}</span> planned{t.share !== null ? <> · <span className="mono">{Math.round(t.share * 100)}%</span> of income</> : null}</p>
            </div>
            <div className="table-wrap">
<table className="ledger">
              <thead>
                <tr><th>Category</th><th className="num">Spent</th><th className="num">Bills</th><th className="num">Planned</th></tr>
              </thead>
              <tbody>
                {lines.map((c) => (
                  <tr key={c.categoryId}>
                    <td>{c.name}{c.archived ? <span className="muted"> (archived)</span> : null}</td>
                    <td className={c.spent > c.planned ? "num is-warn" : "num"}>{fmt(c.spent)}</td>
                    <td className="num muted">{c.billTotal > 0 ? fmt(c.billTotal) : ""}</td>
                    <td className="num"><AmountInput label={`Planned for ${c.name}`} value={c.planned} onCommit={savePlanned(c.categoryId, c.name)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
</div>
          </section>
        );
      })}
    </>
  );
}
