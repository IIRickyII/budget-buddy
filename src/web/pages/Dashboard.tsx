import { monthLabel } from "../../shared/dates.ts";
import { GROUPS, SPLIT_TARGETS } from "../../shared/types.ts";
import type { Group } from "../../shared/types.ts";
import { tool } from "../api.ts";
import { useApp, useData, useMoney } from "../app-state.tsx";
import { TxForm } from "../components/TxForm.tsx";
import { Bar, ErrorNote, GROUP_LABEL, MonthSwitcher, PageHead } from "../components/ui.tsx";

const TARGET: Record<Group, string> = {
  needs: `target ${SPLIT_TARGETS.needs * 100}%`,
  wants: `target ${SPLIT_TARGETS.wants * 100}%`,
  savings: `target ${SPLIT_TARGETS.savings * 100}% with debt`,
  debt: `counts toward the ${SPLIT_TARGETS.savings * 100}% with savings`,
};

export function Dashboard() {
  const { month, state } = useApp();
  const fmt = useMoney();
  const { data: ov, error } = useData(() => tool("get_budget_overview", { month }), [month]);
  const { data: ins } = useData(() => tool("get_insights", { month }), [month]);
  const { data: setup } = useData(() => tool("get_setup", {}), []);
  const locale = state?.settings.locale;
  if (!ov) return (
    <>
      <PageHead title="This month"><MonthSwitcher /></PageHead>
      <ErrorNote message={error} />
      {error ? null : <p className="muted">Loading</p>}
    </>
  );
  const tick = ov.pace.isCurrentMonth && ov.pace.dayOfMonth ? ov.pace.dayOfMonth / ov.pace.daysInMonth : null;
  const income = ov.income.expected;
  return (
    <>
      <PageHead title="This month"><MonthSwitcher /></PageHead>
      <ErrorNote message={error} />
      <div className="figures" aria-label={`Figures for ${monthLabel(month, locale)}`}>
        <div className="figure">
          <p className="figure-label">Income</p>
          <p className="figure-value">{fmt(income, true)}</p>
          <p className="small muted"><span className="mono">{fmt(ov.income.received)}</span> received</p>
        </div>
        <div className="figure">
          <p className="figure-label">Planned</p>
          <p className="figure-value">{fmt(ov.planned, true)}</p>
        </div>
        <div className="figure">
          <p className="figure-label">Spent</p>
          <p className="figure-value">{fmt(ov.spent, true)}</p>
          <p className="small muted"><span className="mono">{fmt(ov.remaining)}</span> of plan left</p>
        </div>
        {ov.pace.dailyAllowance !== null ? (
          <div className="figure">
            <p className="figure-label">Left per day</p>
            <p className="figure-value">{fmt(ov.pace.dailyAllowance, true)}</p>
            <p className="small muted">{ov.pace.daysLeft} days left</p>
          </div>
        ) : null}
        <div className="figure">
          <p className="figure-label">Unassigned</p>
          <p className={ov.unassigned < 0 ? "figure-value is-warn" : "figure-value"}>{fmt(ov.unassigned, true)}</p>
          <p className="small muted">{ov.unassigned < 0 ? "Plan is over income" : ov.unassigned === 0 ? "Every unit has a job" : "Income without a job"}</p>
        </div>
      </div>

      <div className="columns">
        <div>
          {ov.planned === 0 ? (
            <div className="card callout">
              <h2>No plan for {monthLabel(month, locale)} yet</h2>
              <p>Draft one from your income, bills and goals. You can change every amount afterwards.</p>
              <p><a className="btn btn-primary" href="#/plan">Draft a plan</a></p>
            </div>
          ) : null}
          {GROUPS.map((g) => {
            const lines = ov.categories.filter((c) => c.group === g && (c.planned > 0 || c.spent > 0));
            if (!lines.length) return null;
            const total = ov.groups[g];
            return (
              <section className="card group" key={g} aria-labelledby={`g-${g}`}>
                <div className="group-head">
                  <h2 id={`g-${g}`}>{GROUP_LABEL[g]}</h2>
                  <p className="small">
                    <span className="mono">{fmt(total.spent)}</span> spent of <span className="mono">{fmt(total.planned)}</span>
                    {total.share !== null ? <> · <span className="mono">{Math.round(total.share * 100)}%</span> of income <span className="muted">({TARGET[g]})</span></> : null}
                  </p>
                </div>
                <ul className="cat-list">
                  {lines.map((c) => (
                    <li key={c.categoryId}>
                      <div className="cat-row">
                        <span>{c.name}</span>
                        <span className="mono num">
                          {fmt(c.spent)} <span className="muted">/ {fmt(c.planned)}</span>
                        </span>
                      </div>
                      <Bar value={c.spent} max={c.planned} tick={tick} label={`${c.name}: ${fmt(c.spent)} spent of ${fmt(c.planned)} planned`} />
                      {c.spent > c.planned ? <p className="small is-warn">Over by {fmt(c.spent - c.planned)}</p> : null}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {ov.uncategorized > 0 ? <p className="notice">{fmt(ov.uncategorized)} of expenses has no category. <a href="#/transactions">Categorise transactions</a></p> : null}
          <section className="card" aria-labelledby="quick-add">
            <h2 id="quick-add">Add a transaction</h2>
            {setup ? <TxForm simple categories={setup.categories} /> : null}
          </section>
        </div>

        <aside className="side">
          <section className="card" aria-labelledby="insights">
            <h2 id="insights">Insights</h2>
            {ins?.items.length ? (
              <ul className="insights">
                {ins.items.map((i, k) => (
                  <li key={k} className={`tone-${i.tone}`}>
                    <span className="tone-label">{i.tone === "warn" ? "Watch" : i.tone === "good" ? "Good" : "Note"}</span> {i.text}
                  </li>
                ))}
              </ul>
            ) : <p className="muted">Nothing to flag.</p>}
          </section>
          <section className="card" aria-labelledby="bills">
            <h2 id="bills">Upcoming bills</h2>
            {ins?.upcomingBills.length ? (
              <ul className="plain-list">
                {ins.upcomingBills.map((b) => (
                  <li key={b.name + b.dueDate} className="split-row">
                    <span>{b.name}<br /><span className="small muted">{new Date(`${b.dueDate}T00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" })} · {b.category}</span></span>
                    <span className="mono num">{fmt(b.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="muted">No bills due soon.</p>}
          </section>
          <section className="card" aria-labelledby="goals">
            <h2 id="goals">Goals</h2>
            {setup?.goals.length ? (
              <ul className="cat-list">
                {setup.goals.filter((g) => g.active).map((g) => (
                  <li key={g.id}>
                    <div className="cat-row"><span>{g.name}</span><span className="mono num">{fmt(g.saved)} <span className="muted">/ {fmt(g.target)}</span></span></div>
                    <Bar value={g.saved} max={g.target} label={`${g.name}: ${fmt(g.saved)} saved of ${fmt(g.target)}`} />
                  </li>
                ))}
              </ul>
            ) : <p className="muted">No goals yet. <a href="#/setup">Add a goal</a></p>}
          </section>
        </aside>
      </div>
    </>
  );
}
