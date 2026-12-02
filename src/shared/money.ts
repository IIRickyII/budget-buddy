// Money is stored as integer cents (major units x 100, for every currency) and
// travels through the API and tools in major units, e.g. 1234.5.

export function toCents(amount: number): number {
  if (!Number.isFinite(amount)) throw new RangeError(`Not a valid amount: ${amount}`);
  // toFixed first so 1.005 * 100 = 100.49999... still rounds to 101.
  return Math.round(Number((amount * 100).toFixed(4)));
}

export function fromCents(cents: number): number {
  return cents / 100;
}

const formatters = new Map<string, Intl.NumberFormat>();

/** Format cents as currency, e.g. formatMoney(123450, "USD") -> "$1,234.50". */
export function formatMoney(
  cents: number,
  currency: string,
  opts: { locale?: string; whole?: boolean } = {},
): string {
  const key = `${currency}|${opts.locale ?? ""}|${opts.whole ? 1 : 0}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(opts.locale, {
      style: "currency",
      currency,
      ...(opts.whole ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}),
    });
    formatters.set(key, formatter);
  }
  return formatter.format(cents / 100);
}

export function isCurrencyCode(code: string): boolean {
  return Intl.supportedValuesOf("currency").includes(code);
}
