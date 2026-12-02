// Calendar helpers shared by the server and the web app.
// Months are "YYYY-MM" and dates "YYYY-MM-DD", both in the user's local calendar.

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const pad = (n: number) => String(n).padStart(2, "0");

function parts(month: string): [number, number] {
  const [y, m] = month.split("-");
  return [Number(y), Number(m)];
}

export function monthOfDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function isoDate(d: Date): string {
  return `${monthOfDate(d)}-${pad(d.getDate())}`;
}

export function addMonths(month: string, n: number): string {
  const [y, m] = parts(month);
  const index = y * 12 + (m - 1) + n;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

/** Whole months from `from` to `to`; positive when `to` is later. */
export function monthsBetween(from: string, to: string): number {
  const [fy, fm] = parts(from);
  const [ty, tm] = parts(to);
  return (ty - fy) * 12 + (tm - fm);
}

export function daysInMonth(month: string): number {
  const [y, m] = parts(month);
  return new Date(y, m, 0).getDate();
}

/** True for a well-formed date that exists on the calendar (no 2026-02-30). */
export function isRealDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  return Number(value.slice(8, 10)) <= daysInMonth(value.slice(0, 7));
}

export function monthLabel(month: string, locale?: string): string {
  const [y, m] = parts(month);
  return new Date(y, m - 1, 1).toLocaleDateString(locale, { month: "long", year: "numeric" });
}
