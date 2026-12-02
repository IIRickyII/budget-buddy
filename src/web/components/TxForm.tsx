import { useState } from "react";
import { isRealDate } from "../../shared/dates.ts";
import type { Category, Transaction } from "../../shared/types.ts";
import { errorText, tool } from "../api.ts";
import { useApp } from "../app-state.tsx";
import { amountText, parseAmount } from "../util.ts";
import { ErrorNote, Field } from "./ui.tsx";

interface Props {
  categories: Category[];
  /** Edit this transaction; without it the form adds one. */
  tx?: Transaction;
  /** Only amount, payee, category and date. */
  simple?: boolean;
  onSaved?: () => void;
  onCancel?: () => void;
}

export function TxForm({ categories, tx, simple, onSaved, onCancel }: Props) {
  const { state, bump, toast } = useApp();
  const [type, setType] = useState(tx?.type ?? "expense");
  const [amount, setAmount] = useState(tx ? amountText(tx.amount) : "");
  const [payee, setPayee] = useState(tx?.payee ?? "");
  const [category, setCategory] = useState(tx?.categoryId ? String(tx.categoryId) : "");
  const [date, setDate] = useState(tx?.date ?? state?.today ?? "");
  const [note, setNote] = useState(tx?.note ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const options = categories.filter((c) => !c.archived || c.id === tx?.categoryId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const a = parseAmount(amount);
    const next: Record<string, string> = {};
    if (a === null || a <= 0) next.amount = "Write an amount above zero, such as 12.50.";
    if (!isRealDate(date)) next.date = "Choose a date.";
    setErrors(next);
    if (Object.keys(next).length || a === null) return;
    setBusy(true);
    setFailure(null);
    try {
      if (tx) await tool("update_transaction", { id: tx.id, amount: a, type, payee: payee.trim(), category: category ? Number(category) : null, date, note: note.trim() });
      else await tool("add_transaction", { amount: a, type, payee: payee.trim(), category: category ? Number(category) : undefined, date, note: note.trim() || undefined });
      bump();
      toast(tx ? "Transaction saved." : "Transaction added.");
      if (!tx) {
        setAmount("");
        setPayee("");
        setNote("");
      }
      onSaved?.();
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="row-form" onSubmit={submit} noValidate>
      {simple ? null : (
        <Field label="Type">
          {(p) => (
            <select {...p} value={type} onChange={(e) => setType(e.target.value as "expense" | "income")}>
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </select>
          )}
        </Field>
      )}
      <Field label="Amount" error={errors.amount}>{(p) => <input {...p} className="mono" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" />}</Field>
      <Field label="Payee">{(p) => <input {...p} value={payee} onChange={(e) => setPayee(e.target.value)} maxLength={200} autoComplete="off" />}</Field>
      <Field label="Category">
        {(p) => (
          <select {...p} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Uncategorised</option>
            {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
      </Field>
      <Field label="Date" error={errors.date}>{(p) => <input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
      {simple ? null : <Field label="Note">{(p) => <input {...p} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} autoComplete="off" />}</Field>}
      <div className="row-actions">
        <button className="btn btn-primary" disabled={busy}>{tx ? "Save transaction" : "Add transaction"}</button>
        {onCancel ? <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button> : null}
      </div>
      <ErrorNote message={failure} />
    </form>
  );
}
