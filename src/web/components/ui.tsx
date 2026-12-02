import { useId, useState } from "react";
import type { ReactNode } from "react";
import { addMonths, monthLabel } from "../../shared/dates.ts";
import type { Group } from "../../shared/types.ts";
import { useApp, useMoney } from "../app-state.tsx";

export const GROUP_LABEL: Record<Group, string> = { needs: "Needs", wants: "Wants", savings: "Savings", debt: "Debt" };

interface FieldProps {
  label: string;
  error?: string;
  hint?: string;
  children: (p: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
}

/** A visible label, the control, and its message underneath. */
export function Field({ label, error, hint, children }: FieldProps) {
  const id = useId();
  const note = error ? `${id}-e` : hint ? `${id}-h` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": note })}
      {error ? (
        <p className="field-error" id={`${id}-e`}>
          {error}
        </p>
      ) : hint ? (
        <p className="field-hint" id={`${id}-h`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function MonthSwitcher() {
  const { month, setMonth, state } = useApp();
  if (!month) return null;
  const label = monthLabel(month, state?.settings.locale);
  return (
    <div className="month-switcher" role="group" aria-label="Month">
      <button type="button" className="btn btn-secondary btn-icon" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month">
        &lsaquo;
      </button>
      <span className="month-label" aria-live="polite">
        {label}
      </span>
      <button type="button" className="btn btn-secondary btn-icon" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month">
        &rsaquo;
      </button>
    </div>
  );
}

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <h1>{title}</h1>
      {children}
    </div>
  );
}

/** Thin bar: value/max, a warn fill when over, and an optional tick at a fraction of the track. */
export function Bar({ value, max, tick, label }: { value: number; max: number; tick?: number | null; label: string }) {
  const over = max > 0 && value > max;
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : value > 0 ? 100 : 0;
  return (
    <div className="bar" role="img" aria-label={label}>
      <div className={over ? "bar-fill is-over" : "bar-fill"} style={{ width: `${pct}%` }} />
      {tick != null ? <div className="bar-tick" style={{ left: `${Math.min(100, tick * 100)}%` }} /> : null}
    </div>
  );
}

/** Needs / wants / savings and debt as a share of income, one stacked bar with markers at the 50% and 80% targets. */
export function SplitMeter({ needs, wants, saving, income }: { needs: number; wants: number; saving: number; income: number }) {
  const fmt = useMoney();
  if (income <= 0) return <p className="muted">Add income to see the split.</p>;
  const parts = [
    { key: "needs", label: "Needs", target: 50, value: needs },
    { key: "wants", label: "Wants", target: 30, value: wants },
    { key: "saving", label: "Savings and debt", target: 20, value: saving },
  ];
  const total = needs + wants + saving;
  const scale = Math.max(income, total);
  return (
    <div className="split">
      <div className="split-bar" role="img" aria-label={parts.map((p) => `${p.label} ${Math.round((p.value / income) * 100)}% of income, target ${p.target}%`).join("; ")}>
        {parts.map((p) => (
          <div key={p.key} className={`split-seg split-${p.key}`} style={{ width: `${(p.value / scale) * 100}%` }} />
        ))}
        <span className="split-mark" style={{ left: `${(income * 0.5 / scale) * 100}%` }} />
        <span className="split-mark" style={{ left: `${(income * 0.8 / scale) * 100}%` }} />
      </div>
      <ul className="split-legend">
        {parts.map((p) => (
          <li key={p.key}>
            <span className={`swatch split-${p.key}`} aria-hidden="true" />
            <span>{p.label}</span>
            <span className="mono">
              {Math.round((p.value / income) * 100)}% <span className="muted">of income, target {p.target}%</span>
            </span>
            <span className="mono muted">{fmt(p.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A delete button that asks "Delete?" before it acts. */
export function ConfirmDelete({ onConfirm, what }: { onConfirm: () => void; what: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" className="btn btn-secondary btn-danger" onClick={() => setAsking(true)} aria-label={`Delete ${what}`}>
        Delete
      </button>
    );
  return (
    <span className="confirm-row">
      <button type="button" className="btn btn-danger-solid" onClick={onConfirm} aria-label={`Confirm delete ${what}`}>
        Delete {what}
      </button>
      <button type="button" className="btn btn-secondary" onClick={() => setAsking(false)}>
        Keep
      </button>
    </span>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  return message ? (
    <p className="notice notice-warn" role="alert">
      {message}
    </p>
  ) : null;
}

export function Toasts() {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={t.kind === "error" ? "toast toast-error" : "toast"}>
          <span>{t.text}</span>
          <button type="button" className="toast-close" onClick={() => dismissToast(t.id)} aria-label="Dismiss message">
            &times;
          </button>
        </div>
      ))}
    </div>
  );
}

function inline(text: string, key: string): ReactNode[] {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={`${key}${i}`}>{part}</strong> : part));
}

/** Paragraphs, line breaks, "- " bullets and **bold**, as React elements. */
export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  let para: string[] = [];
  const flushList = () => {
    if (list.length) blocks.push(<ul key={`u${blocks.length}`}>{list.map((l, i) => <li key={i}>{inline(l, `l${i}`)}</li>)}</ul>);
    list = [];
  };
  const flushPara = () => {
    if (para.length)
      blocks.push(
        <p key={`p${blocks.length}`}>
          {para.map((l, i) => (
            <span key={i}>
              {i > 0 ? <br /> : null}
              {inline(l, `p${i}`)}
            </span>
          ))}
        </p>,
      );
    para = [];
  };
  for (const line of text.split("\n")) {
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      flushPara();
      list.push(bullet[1]);
    } else if (line.trim() === "") {
      flushList();
      flushPara();
    } else {
      flushList();
      para.push(line);
    }
  }
  flushList();
  flushPara();
  return <div className="rich">{blocks}</div>;
}
