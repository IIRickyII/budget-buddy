import { useState } from "react";
import type { Transaction } from "../../shared/types.ts";
import { errorText, tool } from "../api.ts";
import { useApp, useData, useMoney } from "../app-state.tsx";
import { ImportPanel } from "../components/ImportPanel.tsx";
import { TxForm } from "../components/TxForm.tsx";
import { ConfirmDelete, ErrorNote, PageHead } from "../components/ui.tsx";

export function TransactionsPage() {
  const { month: viewMonth, setMonth: setViewMonth, bump, toast } = useApp();
  const fmt = useMoney();
  const [month, setMonth] = useState(viewMonth);
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [panel, setPanel] = useState<"" | "add" | "import">("");
  const [editing, setEditing] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const { data: setup } = useData(() => tool("get_setup", {}), []);
  const { data: list, error } = useData(
    () =>
      tool("list_transactions", {
        month: month || undefined,
        uncategorized: category === "none" ? true : undefined,
        category: category && category !== "none" ? Number(category) : undefined,
        search: search.trim() || undefined,
        type: type === "expense" || type === "income" ? type : undefined,
        limit: 500,
      }),
    [month, category, search, type],
  );
  const categories = setup?.categories ?? [];

  const setCat = async (tx: Transaction, value: string) => {
    try {
      await tool("update_transaction", { id: tx.id, category: value ? Number(value) : null });
      bump();
    } catch (e) {
      toast(errorText(e), "error");
    }
  };
  const remove = async (tx: Transaction) => {
    try {
      await tool("delete_transaction", { id: tx.id });
      bump();
      toast("Transaction deleted.");
    } catch (e) {
      setFailure(errorText(e));
    }
  };

  return (
    <>
      <PageHead title="Transactions">
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={() => setPanel(panel === "add" ? "" : "add")}>Add a transaction</button>
          <button type="button" className="btn btn-secondary" onClick={() => setPanel(panel === "import" ? "" : "import")}>Import CSV</button>
        </div>
      </PageHead>
      {panel === "add" ? (
        <section className="card" aria-labelledby="add-h">
          <h2 id="add-h">New transaction</h2>
          <TxForm categories={categories} onSaved={() => setPanel("")} onCancel={() => setPanel("")} />
        </section>
      ) : null}
      {panel === "import" ? <ImportPanel categories={categories} onClose={() => setPanel("")} /> : null}

      <form className="filters" role="search" aria-label="Filter transactions" onSubmit={(e) => e.preventDefault()}>
        <div className="field">
          <label htmlFor="f-month">Month</label>
          <input id="f-month" type="month" value={month} onChange={(e) => { setMonth(e.target.value); if (e.target.value) setViewMonth(e.target.value); }} />
        </div>
        <div className="field">
          <label htmlFor="f-cat">Category</label>
          <select id="f-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            <option value="none">Uncategorised</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-type">Type</label>
          <select id="f-type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Expenses and income</option>
            <option value="expense">Expenses</option>
            <option value="income">Income</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-search">Search payee or note</label>
          <input id="f-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
        </div>
      </form>

      <ErrorNote message={error ?? failure} />
      {!list ? (error ? null : <p className="muted">Loading</p>) : list.length === 0 ? (
        <p className="muted">No transactions match. Change the filters or add one.</p>
      ) : (
        <div className="table-wrap">
          <table className="ledger tx-table">
            <thead>
              <tr><th>Date</th><th>Payee</th><th>Category</th><th className="num">Amount</th><th>Note</th><th><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody>
              {list.map((tx) =>
                editing === tx.id ? (
                  <tr key={tx.id}>
                    <td colSpan={6} className="edit-cell">
                      <TxForm tx={tx} categories={categories} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />
                    </td>
                  </tr>
                ) : (
                  <tr key={tx.id}>
                    <td className="mono">{tx.date}</td>
                    <td>{tx.payee || <span className="muted">No payee</span>}</td>
                    <td>
                      {tx.type === "income" ? (
                        <span className="muted">Income</span>
                      ) : (
                        <select aria-label={`Category for ${tx.payee || tx.date}`} value={tx.categoryId ?? ""} onChange={(e) => void setCat(tx, e.target.value)}>
                          <option value="">Uncategorised</option>
                          {categories.filter((c) => !c.archived || c.id === tx.categoryId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      )}
                    </td>
                    <td className={tx.type === "income" ? "num amt-income" : "num"}>{tx.type === "income" ? "+" : "−"}{fmt(tx.amount)}<span className="sr-only">{tx.type === "income" ? " income" : " expense"}</span></td>
                    <td className="small muted">{tx.note}</td>
                    <td className="row-actions-cell">
                      <button type="button" className="btn btn-secondary" onClick={() => setEditing(tx.id)} aria-label={`Edit ${tx.payee || tx.date}`}>Edit</button>
                      <ConfirmDelete what={tx.payee || "transaction"} onConfirm={() => void remove(tx)} />
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
