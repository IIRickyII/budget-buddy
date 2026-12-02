import type { ImportRow } from "../shared/api.ts";
import { isRealDate } from "../shared/dates.ts";
import { UserError } from "./budget.ts";

// Bank-statement CSV reader: no library, tolerant of the formats banks export.

export const MAX_CSV_BYTES = 2 * 1024 * 1024;
export const MAX_CSV_ROWS = 5000;

export interface ParsedCsv {
  rows: ImportRow[];
  /** Data lines with no readable date or amount. */
  skipped: number;
  dateFormat: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Split text into records of fields: quotes, embedded delimiters and newlines, CRLF. Blank lines are dropped. */
function records(text: string, delimiter: string, max = Infinity): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const endRow = () => {
    row.push(field);
    field = "";
    if (row.length > 1 || row[0]!.trim() !== "") out.push(row);
    row = [];
  };
  for (let i = 0; i < text.length && out.length < max; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') (field += '"'), i++;
      else quoted = false;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === delimiter) (row.push(field), (field = ""));
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else field += ch;
  }
  if (out.length < max && (field !== "" || row.length)) endRow();
  return out;
}

/** The delimiter whose first records agree most on a field count above one. */
function detectDelimiter(text: string): string {
  let best = ",";
  let bestScore: [number, number] = [0, 0];
  for (const d of [",", ";", "\t"]) {
    const counts = new Map<number, number>();
    for (const r of records(text, d, 20)) counts.set(r.length, (counts.get(r.length) ?? 0) + 1);
    const [width, freq] = [...counts].filter(([w]) => w > 1).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [0, 0];
    if (freq > bestScore[0] || (freq === bestScore[0] && width > bestScore[1])) (best = d), (bestScore = [freq, width]);
  }
  return best;
}

// ------------------------------------------------------------------ amounts

/** "$1,234.50", "(45.00)", "45.00-", "1.234,56", "2,500 DR", "-12" -> signed number; null if unreadable. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  let sign = 1;
  if (/\bDR\b\.?$/i.test(s) || /^DR\b/i.test(s)) sign = -1;
  s = s.replace(/\b(CR|DR)\b\.?/gi, "").trim();
  if (/^\(.*\)$/.test(s)) (sign = -1), (s = s.slice(1, -1));
  s = s.replace(/[^\d.,+-]/g, "");
  if (s.endsWith("-")) (sign = -sign), (s = s.slice(0, -1));
  if (s.startsWith("-")) (sign = -sign), (s = s.slice(1));
  s = s.replace(/^\+/, "");
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? "." : ",";
    s = s.split(decimal === "." ? "," : ".").join("");
    if (decimal === ",") s = s.replace(",", ".");
  } else if (lastComma >= 0) {
    const thousands = /^\d{1,3}(,\d{3})+$/.test(s) || /^\d{1,2}(,\d{2})+,\d{3}$/.test(s);
    s = thousands ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if ((s.match(/\./g) ?? []).length > 1) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? sign * n : null;
}

// -------------------------------------------------------------------- dates

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const monthIndex = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/** Locales that write month first. */
function monthFirstLocale(locale: string): boolean {
  try {
    return new Intl.Locale(locale).maximize().region === "US";
  } catch {
    return false;
  }
}

type Numeric = { a: number; b: number; y: number; sep: string };

function numericParts(cell: string): Numeric | null {
  const m = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{2}|\d{4})$/.exec(cell);
  if (!m) return null;
  const y = Number(m[4]);
  return { a: Number(m[1]), b: Number(m[3]), y: m[4]!.length === 2 ? 2000 + y : y, sep: m[2]! };
}

function clean(cell: string): string {
  return cell.trim().replace(/[T\s]\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*(am|pm|z)?$/i, "");
}

function parseDate(cell: string, dayFirst: boolean): { iso: string; format: string } | null {
  const s = clean(cell);
  const done = (y: number, m: number, d: number, format: string) => {
    const iso = `${y}-${pad(m)}-${pad(d)}`;
    return isRealDate(iso) ? { iso, format } : null;
  };
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return done(Number(m[1]), Number(m[2]), Number(m[3]), "YYYY-MM-DD");
  const n = numericParts(s);
  if (n) {
    const [d, mo] = dayFirst ? [n.a, n.b] : [n.b, n.a];
    return done(n.y, mo, d, `${dayFirst ? "DD" : "MM"}${n.sep}${dayFirst ? "MM" : "DD"}${n.sep}YYYY`);
  }
  m = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{4})$/.exec(s);
  if (m && monthIndex(m[2]!) > 0) return done(Number(m[3]), monthIndex(m[2]!), Number(m[1]), "DD MMM YYYY");
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(s);
  if (m && monthIndex(m[1]!) > 0) return done(Number(m[3]), monthIndex(m[1]!), Number(m[2]), "MMM D, YYYY");
  return null;
}

/** Day-first or month-first: decided by the data (a part above 12), else by the locale. */
function decideDayFirst(cells: string[], locale: string): boolean {
  let dayFirst = false;
  let monthFirst = false;
  for (const c of cells) {
    const n = numericParts(clean(c));
    if (!n) continue;
    if (n.a > 12) dayFirst = true;
    if (n.b > 12) monthFirst = true;
  }
  if (dayFirst !== monthFirst) return dayFirst;
  return !monthFirstLocale(locale);
}

// ------------------------------------------------------------------- header

interface Columns {
  date: number;
  desc: number;
  amount: number;
  debit: number;
  credit: number;
  category: number;
  note: number;
}

const find = (cells: string[], test: RegExp) => cells.findIndex((c) => test.test(c));

function readHeader(row: string[]): Columns | null {
  const h = row.map((c) => c.trim().toLowerCase());
  const cols: Columns = {
    date: find(h, /^date$/) >= 0 ? find(h, /^date$/) : find(h, /date/),
    desc: -1,
    debit: find(h, /debit|withdraw|paid out|money out/),
    credit: find(h, /credit|deposit|paid in|money in/),
    amount: find(h, /^(amount|value|transaction amount|amt)$/) >= 0 ? find(h, /^(amount|value|transaction amount|amt)$/) : find(h, /amount/),
    category: find(h, /categor/),
    note: find(h, /^(notes?|remarks?|comments?)$/),
  };
  for (const re of [/payee|merchant/, /description|narration|details|particulars/, /memo|reference|name/]) {
    cols.desc = find(h, re);
    if (cols.desc >= 0) break;
  }
  const hasMoney = cols.amount >= 0 || cols.debit >= 0 || cols.credit >= 0;
  return cols.date >= 0 && hasMoney ? cols : null;
}

// --------------------------------------------------------------------- main

export function parseCsv(input: string, locale = "en-US"): ParsedCsv {
  if (Buffer.byteLength(input) > MAX_CSV_BYTES) throw new UserError("That file is larger than 2 MB. Split it into smaller files and import them one at a time.");
  const text = input.replace(/^\uFEFF/, "");
  const all = records(text, detectDelimiter(text));
  const headerAt = all.slice(0, 10).findIndex((r) => readHeader(r));
  if (headerAt < 0) throw new UserError("I could not find a header row with a Date column and an Amount (or Debit and Credit) column.");
  const cols = readHeader(all[headerAt]!)!;
  const data = all.slice(headerAt + 1);
  if (data.length > MAX_CSV_ROWS) throw new UserError(`That file has ${data.length} rows; the limit is ${MAX_CSV_ROWS}. Split it and import it in parts.`);

  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
  const dayFirst = decideDayFirst(data.map((r) => cell(r, cols.date)), locale);

  let skipped = 0;
  let dateFormat: string | null = null;
  const parsed: { date: string; amount: number; type: ImportRow["type"] | null; payee: string; category: string | null; note: string }[] = [];
  for (const r of data) {
    const d = parseDate(cell(r, cols.date), dayFirst);
    let amount: number | null = null;
    let type: ImportRow["type"] | null = null;
    if (cols.debit >= 0 || cols.credit >= 0) {
      const debit = parseAmount(cell(r, cols.debit)) ?? 0;
      const credit = parseAmount(cell(r, cols.credit)) ?? 0;
      if (Math.abs(debit) > 0) [amount, type] = [Math.abs(debit), "expense"];
      else if (Math.abs(credit) > 0) [amount, type] = [Math.abs(credit), "income"];
    } else {
      amount = parseAmount(cell(r, cols.amount));
    }
    if (!d || amount === null || amount === 0) {
      skipped++;
      continue;
    }
    dateFormat ??= d.format;
    parsed.push({ date: d.iso, amount, type, payee: cell(r, cols.desc), category: cell(r, cols.category) || null, note: cell(r, cols.note) });
  }

  // One signed amount column: negative = expense, positive = income, unless nothing is negative.
  const allPositive = parsed.every((p) => p.amount > 0);
  const rows = parsed.map((p): ImportRow => {
    const type = p.type ?? (allPositive || p.amount < 0 ? "expense" : "income");
    return { date: p.date, amount: Math.abs(p.amount), type, payee: p.payee, category: type === "income" ? null : p.category, note: p.note };
  });
  return { rows, skipped, dateFormat: dateFormat ?? (dayFirst ? "DD/MM/YYYY" : "MM/DD/YYYY") };
}
