import { SPLIT_TARGETS, type Group } from "../shared/types.ts";

// The built-in monthly planner. Pure: cents in, cents out.
//
// Zero-based: every unit of income is assigned.
//   1. Bills are fixed and never trimmed.
//   2. Savings goals get what keeps them on schedule.
//   3. Flexible categories get the user's recent average, or a starter share
//      of the 50/30/20 guide when there is no history yet.
//   4. If that exceeds income, trim wants, then up to half of flexible needs,
//      then extra debt payments, then goals. Leftover goes to savings.

export interface PlannerCategory {
  id: number;
  name: string;
  group: Group;
}
export interface PlannerBill {
  categoryId: number;
  name: string;
  amount: number;
}
export interface PlannerGoal {
  categoryId: number;
  name: string;
  /** Still to save, in cents, as of the start of the month being planned. */
  remaining: number;
  /** Months left including this one; null when the goal has no deadline. */
  monthsLeft: number | null;
}
export interface PlannerInput {
  /** Expected income for the month, in cents. */
  income: number;
  /** Active categories in display order. */
  categories: PlannerCategory[];
  bills: PlannerBill[];
  goals: PlannerGoal[];
  /** Average monthly spending per category over recent months, in cents. */
  history: ReadonlyMap<number, number>;
  /** Formats cents for the warning texts. */
  fmt: (cents: number) => string;
}
export interface PlannerLine {
  categoryId: number;
  amount: number;
  reason: string;
}
export interface PlannerResult {
  lines: PlannerLine[];
  /** income - total planned; 0 for a balanced plan, negative when bills alone exceed income. */
  unassigned: number;
  warnings: string[];
}

export const NO_DEADLINE_MONTHS = 12;

// Starter weights for flexible categories with no history, matched on the name.
const WEIGHTS: [RegExp, number][] = [
  [/rent|housing|mortgage/i, 6],
  [/grocer|supermarket|food/i, 4],
  [/dining|restaurant|takeaway|takeout|eating out/i, 3],
  [/transport|fuel|petrol|commute|transit|car\b/i, 2],
  [/utilit|electric|water|power|energy/i, 2],
  [/shopping|clothes|clothing/i, 2],
  [/entertain|fun|hobb|leisure/i, 2],
  [/travel|holiday|vacation|trip/i, 2],
];

function weightOf(name: string): number {
  for (const [pattern, weight] of WEIGHTS) if (pattern.test(name)) return weight;
  return 1;
}

interface Slot {
  category: PlannerCategory;
  fixed: number;
  goal: number;
  flex: number;
  reasons: string[];
}

export function planBudget(input: PlannerInput): PlannerResult {
  const { income, categories, bills, goals, history, fmt } = input;
  const warnings: string[] = [];
  // Round to whole units, or to tens on larger incomes, so plans read cleanly.
  const step = income >= 2_000_000 ? 1_000 : 100;
  const roundTo = (c: number) => Math.round(c / step) * step;
  const ceilTo = (c: number) => Math.ceil(c / step) * step;
  const floorTo = (c: number) => Math.floor(c / step) * step;

  const slots = new Map<number, Slot>();
  for (const category of categories) {
    slots.set(category.id, { category, fixed: 0, goal: 0, flex: 0, reasons: [] });
  }
  const all = [...slots.values()];
  const total = () => all.reduce((sum, s) => sum + s.fixed + s.goal + s.flex, 0);

  // 1. Bills.
  const billNames = new Map<number, string[]>();
  for (const bill of bills) {
    const slot = slots.get(bill.categoryId);
    if (!slot) continue;
    slot.fixed += bill.amount;
    billNames.set(bill.categoryId, [...(billNames.get(bill.categoryId) ?? []), bill.name]);
  }
  for (const [id, names] of billNames) slots.get(id)!.reasons.push(`Bills: ${names.join(", ")}`);

  // 2. Goals.
  const goalIds = new Set<number>();
  for (const goal of goals) {
    const slot = slots.get(goal.categoryId);
    if (!slot) continue;
    goalIds.add(goal.categoryId);
    if (goal.remaining <= 0) {
      slot.reasons.push(`${goal.name} is fully funded`);
      continue;
    }
    const months = Math.max(1, goal.monthsLeft ?? NO_DEADLINE_MONTHS);
    slot.goal += Math.min(goal.remaining, ceilTo(goal.remaining / months));
    slot.reasons.push(
      goal.monthsLeft === null
        ? `${goal.name}: no deadline, spread over ${NO_DEADLINE_MONTHS} months`
        : months === 1
          ? `${goal.name}: the rest is due this month`
          : `${goal.name}: ${months} months left to the target date`,
    );
  }

  // 3. Flexible categories (no bills, not a goal).
  const flexible = all.filter((s) => s.fixed === 0 && !goalIds.has(s.category.id));
  const fixedIn = (group: Group) =>
    all.filter((s) => s.category.group === group).reduce((sum, s) => sum + s.fixed, 0);
  const pools: Partial<Record<Group, number>> = {
    needs: Math.max(0, income * SPLIT_TARGETS.needs - fixedIn("needs")),
    wants: Math.max(0, income * SPLIT_TARGETS.wants - fixedIn("wants")),
  };
  for (const group of ["needs", "wants", "debt"] as const) {
    const inGroup = flexible.filter((s) => s.category.group === group);
    const known = inGroup.filter((s) => history.has(s.category.id));
    const unknown = inGroup.filter((s) => !history.has(s.category.id));
    for (const slot of known) {
      slot.flex = roundTo(history.get(slot.category.id)!);
      slot.reasons.push("Your recent monthly average");
    }
    const pool = pools[group];
    if (pool === undefined || unknown.length === 0) continue; // debt without history stays at 0
    const left = Math.max(0, pool - known.reduce((sum, s) => sum + s.flex, 0));
    const weights = unknown.reduce((sum, s) => sum + weightOf(s.category.name), 0);
    for (const slot of unknown) {
      slot.flex = roundTo((left * weightOf(slot.category.name)) / weights);
      slot.reasons.push("Starter estimate from the 50/30/20 guide");
    }
  }

  if (income <= 0) {
    warnings.push("No income is set for this month. Add your take-home pay so the plan can balance.");
    return finish();
  }

  // 4. Fit the plan to the income.
  let over = total() - income;
  const trim = (pick: Slot[], key: "flex" | "goal", fraction: number): number => {
    const caps = pick.map((s) => floorTo(s[key] * fraction));
    const capTotal = caps.reduce((a, b) => a + b, 0);
    if (over <= 0 || capTotal <= 0) return 0;
    const target = Math.min(over, capTotal);
    let cut = 0;
    pick.forEach((slot, i) => {
      const share = Math.min(caps[i], ceilTo((target * caps[i]) / capTotal));
      slot[key] -= share;
      cut += share;
    });
    over -= cut;
    return cut;
  };
  const byGroup = (group: Group) => flexible.filter((s) => s.category.group === group);

  const wantsCut = trim(byGroup("wants"), "flex", 1);
  if (wantsCut > 0) warnings.push(`Wants were cut by ${fmt(wantsCut)} to fit your income.`);
  const needsCut = trim(byGroup("needs"), "flex", 0.5);
  if (needsCut > 0) warnings.push(`Flexible needs were cut by ${fmt(needsCut)}. Check that groceries and transport still cover the month.`);
  const debtCut = trim(byGroup("debt"), "flex", 1);
  if (debtCut > 0) warnings.push(`Extra debt payments were cut by ${fmt(debtCut)}.`);
  const goalCut = trim(all.filter((s) => s.goal > 0), "goal", 1);
  if (goalCut > 0) warnings.push(`Goals get ${fmt(goalCut)} less than they need this month and will fall behind schedule.`);
  if (over > 0) warnings.push(`Bills alone exceed income by ${fmt(over)}. Cut a bill or add income to balance the plan.`);

  // Leftover (including rounding from the trims) goes to savings.
  if (over < 0) {
    const leftover = -over;
    const savings = all.find((s) => s.category.group === "savings" && !goalIds.has(s.category.id));
    const goalSlots = goals
      .filter((g) => slots.has(g.categoryId) && g.remaining > 0)
      .sort((a, b) => (a.monthsLeft ?? Infinity) - (b.monthsLeft ?? Infinity))
      .map((g) => slots.get(g.categoryId)!);
    if (savings) {
      savings.flex += leftover;
      savings.reasons.push("Leftover after bills, spending and goals");
    } else if (goalSlots.length > 0) {
      goalSlots[0].goal += leftover;
      goalSlots[0].reasons.push("Extra from leftover income");
    } else {
      warnings.push(`${fmt(leftover)} is left unassigned. Add a savings category to put it to work.`);
    }
  }
  return finish();

  function finish(): PlannerResult {
    const lines = all.map((s) => ({
      categoryId: s.category.id,
      amount: s.fixed + s.goal + s.flex,
      reason: s.reasons.join("; ") || "Nothing planned",
    }));
    return { lines, unassigned: income - lines.reduce((sum, l) => sum + l.amount, 0), warnings };
  }
}
