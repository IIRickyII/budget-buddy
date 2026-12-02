/** Read a typed amount; null when empty or not a number. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/,/g, "").trim();
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Amounts shown in an input: no trailing zeros, no grouping. */
export function amountText(n: number): string {
  return String(Math.round(n * 100) / 100);
}
