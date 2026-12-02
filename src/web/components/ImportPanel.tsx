import { useState } from "react";
import type { ImportPreview, ImportRow } from "../../shared/api.ts";
import type { Category } from "../../shared/types.ts";
import { api, errorText } from "../api.ts";
import { useApp, useMoney } from "../app-state.tsx";
import { ErrorNote, Field } from "./ui.tsx";

interface Row extends ImportRow {
  include: boolean;
}

export function ImportPanel({ categories, onClose }: { categories: Category[]; onClose: () => void }) {
  const { bump, toast } = useApp();
  const fmt = useMoney();
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const names = categories.filter((c) => !c.archived).map((c) => c.name);

  const readFile = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCsv(String(reader.result ?? ""));
    reader.onerror = () => setFailure("That file could not be read.");
    reader.readAsText(file);
  };

  const read = async () => {
    if (!csv.trim()) return setFailure("Paste the CSV text or choose a file first.");
    setBusy(true);
    setFailure(null);
    try {
      const p = await api<ImportPreview>("POST", "/api/import/preview", { csv });
      setPreview(p);
      setRows(p.rows.map((r) => ({ ...r, include: true })));
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    const chosen = rows.filter((r) => r.include).map(({ include: _include, ...r }) => r);
    if (!chosen.length) return setFailure("Tick at least one row to add.");
    setBusy(true);
    setFailure(null);
    try {
      const { added } = await api<{ added: number }>("POST", "/api/import/commit", { rows: chosen });
      toast(`Added ${added} transaction${added === 1 ? "" : "s"}`);
      bump();
      onClose();
    } catch (e) {
      setFailure(errorText(e));
      setBusy(false);
    }
  };

  const patch = (i: number, p: Partial<Row>) => setRows((cur) => cur.map((r, j) => (j === i ? { ...r, ...p } : r)));

  return (
    <section className="card" aria-labelledby="import-h">
      <h2 id="import-h">Import CSV</h2>
      {!preview ? (
        <>
          <Field label="Choose a CSV file">{(p) => <input {...p} type="file" accept=".csv,text/csv,text/plain" onChange={(e) => readFile(e.target.files?.[0])} />}</Field>
          <Field label="Or paste the CSV text" hint="A bank export with a date, a description and an amount works.">
            {(p) => <textarea {...p} rows={6} className="mono" value={csv} onChange={(e) => setCsv(e.target.value)} />}
          </Field>
          <ErrorNote message={failure} />
          <div className="btn-row">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={read}>{busy ? "Reading" : "Read the CSV"}</button>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">
            Dates read as <span className="mono">{preview.dateFormat}</span>. Categories chosen by {preview.categorizedBy === "claude" ? "Claude" : "built-in rules"}.
            {preview.skipped ? ` ${preview.skipped} ${preview.skipped === 1 ? "line had" : "lines had"} no date or amount and ${preview.skipped === 1 ? "was" : "were"} skipped.` : ""}
          </p>
          <div className="table-wrap">
            <table className="ledger">
              <thead>
                <tr><th>Add</th><th>Date</th><th>Payee</th><th>Category</th><th className="num">Amount</th></tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className={r.include ? undefined : "is-off"}>
                    <td><input type="checkbox" checked={r.include} aria-label={`Add ${r.payee || "row"} on ${r.date}`} onChange={(e) => patch(i, { include: e.target.checked })} /></td>
                    <td className="mono">{r.date}</td>
                    <td>{r.payee}</td>
                    <td>
                      <select aria-label={`Category for ${r.payee || r.date}`} value={r.category ?? ""} onChange={(e) => patch(i, { category: e.target.value || null })}>
                        <option value="">Uncategorised</option>
                        {r.category && !names.includes(r.category) ? <option>{r.category}</option> : null}
                        {names.map((n) => <option key={n}>{n}</option>)}
                      </select>
                    </td>
                    <td className={r.type === "income" ? "num amt-income" : "num"}>{r.type === "income" ? "+" : "−"}{fmt(r.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ErrorNote message={failure} />
          <div className="btn-row">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={commit}>Add {rows.filter((r) => r.include).length} selected</button>
            <button type="button" className="btn btn-secondary" onClick={() => setPreview(null)}>Back to the CSV</button>
          </div>
        </>
      )}
    </section>
  );
}
