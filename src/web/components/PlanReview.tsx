import type { PlanLine } from "../../shared/types.ts";
import { GROUPS } from "../../shared/types.ts";
import { tool } from "../api.ts";
import { useMoney } from "../app-state.tsx";
import { GROUP_LABEL } from "./ui.tsx";

export interface Draft {
  kind: "planner" | "claude";
  month: string;
  income: number;
  lines: PlanLine[];
  warnings: string[];
  rationale?: string;
  tips?: string[];
}

/** Save Claude's plan: every category listed, the rest drop to zero. */
export function applyClaudePlan(draft: Draft) {
  return tool("set_budgets", {
    month: draft.month,
    budgets: draft.lines.map((l) => ({ category: l.categoryId, amount: l.amount })),
    replace: true,
    source: "claude",
    note: draft.rationale?.slice(0, 2000) ?? null,
  });
}

/** Current to proposed amounts per category, grouped, with the reason for each. */
export function PlanReview({ draft }: { draft: Draft }) {
  const fmt = useMoney();
  const total = draft.lines.reduce((s, l) => s + l.amount, 0);
  return (
    <div className="plan-review">
      {draft.rationale ? <p className="rationale">{draft.rationale}</p> : null}
      {draft.tips?.length ? (
        <ul className="tips">
          {draft.tips.map((t) => <li key={t}>{t}</li>)}
        </ul>
      ) : null}
      {draft.warnings.map((w) => (
        <p key={w} className="notice notice-warn">{w}</p>
      ))}
      {GROUPS.map((g) => {
        const lines = draft.lines.filter((l) => l.group === g && (l.amount !== 0 || l.current !== 0));
        if (!lines.length) return null;
        return (
          <section key={g} className="review-group" aria-label={GROUP_LABEL[g]}>
            <h4>{GROUP_LABEL[g]}</h4>
            <div className="table-wrap">
<table className="ledger">
              <thead>
                <tr>
                  <th>Category</th>
                  <th className="num">Now</th>
                  <th className="num">Proposed</th>
                  <th className="reason-col">Why</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.categoryId}>
                    <td>{l.name}</td>
                    <td className="num muted">{fmt(l.current)}</td>
                    <td className="num">{fmt(l.amount)}</td>
                    <td className="reason-col small">{l.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
</div>
          </section>
        );
      })}
      <p className="small">
        Assigns <span className="mono">{fmt(total)}</span> of <span className="mono">{fmt(draft.income)}</span> income.
      </p>
    </div>
  );
}
