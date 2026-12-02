import { tool } from "../api.ts";
import { useData } from "../app-state.tsx";
import { BillForm, CategoryForm, GoalForm, IncomeForm } from "../components/SetupForms.tsx";
import { ErrorNote, PageHead } from "../components/ui.tsx";

/** Each row is its own form; the key changes when the saved values do, so the form reloads them. */
export function SetupPage() {
  const { data: setup, error } = useData(() => tool("get_setup", {}), []);
  if (!setup) return (
    <>
      <PageHead title="Income, bills and goals" />
      <ErrorNote message={error} />
      {error ? null : <p className="muted">Loading</p>}
    </>
  );
  return (
    <>
      <PageHead title="Income, bills and goals" />
      <ErrorNote message={error} />
      <section className="card" aria-labelledby="inc-h">
        <h2 id="inc-h">Income sources</h2>
        {setup.incomes.map((i) => <IncomeForm key={`${i.id}-${i.name}-${i.amount}`} income={i} />)}
        <h3>Add an income source</h3>
        <IncomeForm />
      </section>
      <section className="card" aria-labelledby="bill-h">
        <h2 id="bill-h">Bills</h2>
        {setup.bills.map((b) => <BillForm key={`${b.id}-${b.name}-${b.amount}-${b.dueDay}-${b.categoryId}`} bill={b} categories={setup.categories} />)}
        <h3>Add a bill</h3>
        <BillForm categories={setup.categories} />
      </section>
      <section className="card" aria-labelledby="goal-h">
        <h2 id="goal-h">Goals</h2>
        {setup.goals.map((g) => <GoalForm key={`${g.id}-${g.name}-${g.target}-${g.targetMonth}-${g.startingAmount}-${g.saved}`} goal={g} />)}
        <h3>Add a goal</h3>
        <GoalForm />
      </section>
      <section className="card" aria-labelledby="cat-h">
        <h2 id="cat-h">Categories</h2>
        {setup.categories.map((c) => <CategoryForm key={`${c.id}-${c.name}-${c.group}-${c.archived}`} category={c} />)}
        <h3>Add a category</h3>
        <CategoryForm />
      </section>
    </>
  );
}
