/** Adds amounts without binary floating-point residue: 0.1 + 0.2 must equal
 * a 0.3 budget, not exceed it. Four decimals covers every ISO currency. */
export function sumAmounts(items: { amount: number }[]): number {
  return Math.round(items.reduce((sum, i) => sum + i.amount, 0) * 10_000) / 10_000;
}

/** The currency most of these records use. Charts draw one axis, so they
 * plot this one rather than adding different currencies together. */
export function mainCurrency(items: { currency: string }[], fallback = "LKR"): string {
  const counts = new Map<string, number>();
  for (const i of items) counts.set(i.currency, (counts.get(i.currency) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
}
