import { useState } from "react";
import type { Bill, Category, Goal, IncomeSource } from "../../shared/types.ts";
import { GROUPS } from "../../shared/types.ts";
import { errorText, tool } from "../api.ts";
import { useApp, useMoney } from "../app-state.tsx";
import { amountText, parseAmount } from "../util.ts";
import { Bar, ConfirmDelete, ErrorNote, Field, GROUP_LABEL } from "./ui.tsx";

type Errors = Record<string, string>;

/** Shared save/delete plumbing for the four forms. */
function useSaver(onSaved?: () => void) {
  const { bump, toast } = useApp();
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setFailure(null);
    try {
      await fn();
      bump();
      if (done) toast(done);
      onSaved?.();
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { errors, setErrors, failure, busy, run };
}

function removeItem(kind: "income" | "bill" | "goal", id: number, run: ReturnType<typeof useSaver>["run"]) {
  return () => void run(() => tool("delete_setup_item", { kind, id }), "Deleted.");
}

export function IncomeForm({ income, onSaved }: { income?: IncomeSource; onSaved?: () => void }) {
  const [name, setName] = useState(income?.name ?? "");
  const [amount, setAmount] = useState(income ? amountText(income.amount) : "");
  const { errors, setErrors, failure, busy, run } = useSaver(onSaved);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const a = parseAmount(amount);
    const next: Errors = {};
    if (!name.trim()) next.name = "Write a name, such as Salary.";
    if (a === null || a < 0) next.amount = "Write the monthly take-home amount, such as 3200.";
    setErrors(next);
    if (Object.keys(next).length || a === null) return;
    void run(async () => {
      await tool("save_income", { id: income?.id, name: name.trim(), amount: a });
      if (!income) {
        setName("");
        setAmount("");
      }
    }, income ? "Income saved." : "Income added.");
  };
  return (
    <form className="row-form" onSubmit={submit} noValidate>
      <Field label="Name" error={errors.name}>{(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" />}</Field>
      <Field label="Monthly take-home" error={errors.amount}>{(p) => <input {...p} className="mono" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" />}</Field>
      <div className="row-actions">
        <button className="btn btn-primary" disabled={busy}>{income ? "Save income" : "Add income"}</button>
        {income ? <ConfirmDelete what={income.name} onConfirm={removeItem("income", income.id, run)} /> : null}
      </div>
      <ErrorNote message={failure} />
    </form>
  );
}

export function BillForm({ bill, categories, initial, onSaved }: { bill?: Bill; categories: Category[]; initial?: { name: string; category: string }; onSaved?: () => void }) {
  const options = categories.filter((c) => !c.isGoal && (!c.archived || c.id === bill?.categoryId));
  const [name, setName] = useState(bill?.name ?? initial?.name ?? "");
  const [amount, setAmount] = useState(bill ? amountText(bill.amount) : "");
  const [dueDay, setDueDay] = useState(bill ? String(bill.dueDay) : "1");
  const [category, setCategory] = useState(bill ? String(bill.categoryId) : String(options.find((c) => c.name === initial?.category)?.id ?? ""));
  const { errors, setErrors, failure, busy, run } = useSaver(onSaved);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const a = parseAmount(amount);
    const d = Number(dueDay);
    const next: Errors = {};
    if (!name.trim()) next.name = "Write the bill's name, such as Rent.";
    if (a === null || a < 0) next.amount = "Write the monthly amount, such as 950.";
    if (!Number.isInteger(d) || d < 1 || d > 31) next.dueDay = "Write a day from 1 to 31.";
    if (!category) next.category = "Choose a category.";
    setErrors(next);
    if (Object.keys(next).length || a === null) return;
    void run(async () => {
      await tool("save_bill", { id: bill?.id, name: name.trim(), amount: a, dueDay: d, category: Number(category) });
      if (!bill) {
        setName("");
        setAmount("");
        setCategory("");
      }
    }, bill ? "Bill saved." : "Bill added.");
  };
  return (
    <form className="row-form" onSubmit={submit} noValidate>
      <Field label="Bill" error={errors.name}>{(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" />}</Field>
      <Field label="Amount" error={errors.amount}>{(p) => <input {...p} className="mono" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" />}</Field>
      <Field label="Due day" error={errors.dueDay}>{(p) => <input {...p} className="mono" inputMode="numeric" value={dueDay} onChange={(e) => setDueDay(e.target.value)} autoComplete="off" />}</Field>
      <Field label="Category" error={errors.category}>
        {(p) => (
          <select {...p} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Choose a category</option>
            {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
      </Field>
      <div className="row-actions">
        <button className="btn btn-primary" disabled={busy}>{bill ? "Save bill" : "Add bill"}</button>
        {bill ? <ConfirmDelete what={bill.name} onConfirm={removeItem("bill", bill.id, run)} /> : null}
      </div>
      <ErrorNote message={failure} />
    </form>
  );
}

export function GoalForm({ goal, initialName, onSaved }: { goal?: Goal; initialName?: string; onSaved?: () => void }) {
  const fmt = useMoney();
  const [name, setName] = useState(goal?.name ?? initialName ?? "");
  const [target, setTarget] = useState(goal ? amountText(goal.target) : "");
  const [targetMonth, setTargetMonth] = useState(goal?.targetMonth ?? "");
  const [saved, setSaved] = useState(goal ? amountText(goal.startingAmount) : "");
  const { errors, setErrors, failure, busy, run } = useSaver(onSaved);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = parseAmount(target);
    const s = saved.trim() === "" ? 0 : parseAmount(saved);
    const next: Errors = {};
    if (!name.trim()) next.name = "Write the goal's name, such as Emergency fund.";
    if (t === null || t <= 0) next.target = "Write the total you want to save, such as 5000.";
    if (s === null || s < 0) next.saved = "Write what you have saved so far, or leave it empty.";
    setErrors(next);
    if (Object.keys(next).length || t === null || s === null) return;
    void run(async () => {
      await tool("save_goal", { id: goal?.id, name: name.trim(), target: t, targetMonth: targetMonth || null, startingAmount: s });
      if (!goal) {
        setName("");
        setTarget("");
        setTargetMonth("");
        setSaved("");
      }
    }, goal ? "Goal saved." : "Goal added.");
  };
  return (
    <form className="row-form" onSubmit={submit} noValidate>
      {goal ? (
        <div className="goal-progress">
          <Bar value={goal.saved} max={goal.target} label={`${goal.name}: ${fmt(goal.saved)} saved of ${fmt(goal.target)}`} />
          <p className="small">
            <span className="mono">{fmt(goal.saved)}</span> saved of <span className="mono">{fmt(goal.target)}</span>
            {" · "}
            <span className="mono">{fmt(goal.monthlyNeeded)}</span> a month
            {goal.monthsLeft !== null ? ` · ${goal.monthsLeft > 0 ? `${goal.monthsLeft} months left` : "past its deadline"}` : " · no deadline"}
          </p>
        </div>
      ) : null}
      <Field label="Goal" error={errors.name}>{(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" />}</Field>
      <Field label="Target" error={errors.target}>{(p) => <input {...p} className="mono" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} autoComplete="off" />}</Field>
      <Field label="Target month (optional)">{(p) => <input {...p} type="month" value={targetMonth} onChange={(e) => setTargetMonth(e.target.value)} />}</Field>
      <Field label="Already saved" error={errors.saved}>{(p) => <input {...p} className="mono" inputMode="decimal" value={saved} onChange={(e) => setSaved(e.target.value)} autoComplete="off" />}</Field>
      <div className="row-actions">
        <button className="btn btn-primary" disabled={busy}>{goal ? "Save goal" : "Add goal"}</button>
        {goal ? <ConfirmDelete what={goal.name} onConfirm={removeItem("goal", goal.id, run)} /> : null}
      </div>
      <ErrorNote message={failure} />
    </form>
  );
}

export function CategoryForm({ category, onSaved }: { category?: Category; onSaved?: () => void }) {
  const [name, setName] = useState(category?.name ?? "");
  const [group, setGroup] = useState<Category["group"]>(category?.group ?? "wants");
  const { errors, setErrors, failure, busy, run } = useSaver(onSaved);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setErrors({ name: "Write a category name, such as Groceries." });
    setErrors({});
    void run(async () => {
      await tool("save_category", { id: category?.id, name: name.trim(), group, archived: category?.archived });
      if (!category) setName("");
    }, category ? "Category saved." : "Category added.");
  };
  const toggleArchive = () =>
    void run(() => tool("save_category", { id: category!.id, name: category!.name, group: category!.group, archived: !category!.archived }), category!.archived ? "Category restored." : "Category archived.");
  return (
    <form className="row-form" onSubmit={submit} noValidate>
      <Field label="Category" error={errors.name}>{(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" />}</Field>
      <Field label="Group" hint={category?.isGoal ? "Goal categories stay in savings." : undefined}>
        {(p) => (
          <select {...p} value={group} disabled={category?.isGoal} onChange={(e) => setGroup(e.target.value as Category["group"])}>
            {GROUPS.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
          </select>
        )}
      </Field>
      <div className="row-actions">
        <button className="btn btn-primary" disabled={busy}>{category ? "Save category" : "Add category"}</button>
        {category ? (
          <button type="button" className="btn btn-secondary" onClick={toggleArchive} disabled={busy}>
            {category.archived ? "Restore" : "Archive"}
          </button>
        ) : null}
      </div>
      <ErrorNote message={failure} />
    </form>
  );
}
