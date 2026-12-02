import { test } from "node:test";
import assert from "node:assert/strict";
import { planBudget, type PlannerCategory, type PlannerInput } from "../src/server/planner.ts";

const categories: PlannerCategory[] = [
  { id: 1, name: "Housing", group: "needs" },
  { id: 2, name: "Groceries", group: "needs" },
  { id: 3, name: "Transport", group: "needs" },
  { id: 4, name: "Dining out", group: "wants" },
  { id: 5, name: "Shopping", group: "wants" },
  { id: 6, name: "Emergency fund", group: "savings" },
  { id: 7, name: "Trip", group: "savings" },
  { id: 8, name: "Loan & card payments", group: "debt" },
];
const fmt = (c: number) => `$${(c / 100).toFixed(2)}`;
const base = (over: Partial<PlannerInput> = {}): PlannerInput => ({
  income: 500_000,
  categories,
  bills: [{ categoryId: 1, name: "Rent", amount: 150_000 }],
  goals: [{ categoryId: 7, name: "Trip", remaining: 120_000, monthsLeft: 6 }],
  history: new Map(),
  fmt,
  ...over,
});
const amounts = (r: ReturnType<typeof planBudget>) => new Map(r.lines.map((l) => [l.categoryId, l.amount]));
const sum = (r: ReturnType<typeof planBudget>) => r.lines.reduce((s, l) => s + l.amount, 0);

test("assigns every unit: bills, goal on schedule, 50/30/20 starters, leftover to savings", () => {
  const r = planBudget(base());
  const a = amounts(r);
  assert.equal(sum(r), 500_000);
  assert.equal(r.unassigned, 0);
  assert.equal(a.get(1), 150_000, "rent is funded exactly");
  assert.equal(a.get(7), 20_000, "1,200 over 6 months is 200 a month");
  // Needs pool: 50% of 5,000 minus 1,500 rent = 1,000, split 4:2 by the starter weights.
  assert.equal(a.get(2), 66_700);
  assert.equal(a.get(3), 33_300);
  // Wants pool: 30% of 5,000 = 1,500, split 3:2.
  assert.equal(a.get(4), 90_000);
  assert.equal(a.get(5), 60_000);
  assert.equal(a.get(8), 0, "no extra debt payments without history");
  assert.equal(a.get(6), 80_000, "leftover goes to the non-goal savings category");
  assert.deepEqual(r.warnings, []);
  assert.match(r.lines.find((l) => l.categoryId === 1)!.reason, /Bills: Rent/);
});

test("uses recent averages before starter estimates", () => {
  const r = planBudget(base({ history: new Map([[2, 80_000]]) }));
  const a = amounts(r);
  assert.equal(a.get(2), 80_000, "groceries follows its 3-month average");
  assert.equal(a.get(3), 20_000, "transport gets what is left of the needs pool");
  assert.equal(sum(r), 500_000);
});

test("short income trims wants first and never touches bills", () => {
  const r = planBudget(base({ income: 200_000 }));
  const a = amounts(r);
  assert.equal(a.get(1), 150_000);
  assert.equal(sum(r), 200_000);
  assert.ok(r.warnings.some((w) => w.startsWith("Wants were cut")), r.warnings.join(" | "));
  assert.equal(a.get(7), 20_000, "the goal keeps its amount when trimming wants is enough");
});

test("bills above income: everything else trimmed, shortfall reported", () => {
  const r = planBudget(base({ income: 100_000 }));
  const a = amounts(r);
  assert.equal(a.get(1), 150_000, "bills are never trimmed");
  assert.equal(a.get(7), 0, "goal trimmed to zero");
  assert.equal(r.unassigned, -50_000);
  assert.ok(r.warnings.some((w) => w.includes("Bills alone exceed income by $500.00")), r.warnings.join(" | "));
});

test("no income: a warning, no trimming", () => {
  const r = planBudget(base({ income: 0 }));
  assert.ok(r.warnings[0].startsWith("No income is set"));
  assert.equal(amounts(r).get(1), 150_000);
  assert.ok(r.unassigned < 0);
});

test("larger incomes round flexible amounts to tens", () => {
  const r = planBudget(base({ income: 8_000_000, bills: [{ categoryId: 1, name: "Rent", amount: 2_500_000 }], goals: [] }));
  for (const line of r.lines) {
    if (line.categoryId === 1 || line.categoryId === 6) continue; // exact bill, leftover absorbs rounding
    assert.equal(line.amount % 1_000, 0, `${line.categoryId} -> ${line.amount}`);
  }
  assert.equal(sum(r), 8_000_000);
});

test("a goal with no deadline spreads over 12 months; a funded goal asks for nothing", () => {
  const r = planBudget(
    base({
      goals: [
        { categoryId: 7, name: "Trip", remaining: 120_000, monthsLeft: null },
        { categoryId: 6, name: "Emergency fund", remaining: 0, monthsLeft: 3 },
      ],
    }),
  );
  const a = amounts(r);
  assert.equal(a.get(7) !== undefined && a.get(7)! >= 10_000, true);
  assert.match(r.lines.find((l) => l.categoryId === 6)!.reason, /fully funded/);
  assert.equal(sum(r), 500_000, "with no free savings category the leftover tops up a goal");
});
