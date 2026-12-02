import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../src/server/db.ts";
import { Budget, UserError } from "../src/server/budget.ts";
import { runTool, TOOLS } from "../src/server/tools.ts";

// A fixed clock: 10 December 2026.
const fresh = () => new Budget(openDb(":memory:"), () => new Date(2026, 11, 10, 12));

function setUp() {
  const b = fresh();
  b.updateSettings({ currency: "inr", locale: "en-IN" });
  b.saveIncome({ name: "Salary", amount: 80_000 });
  b.saveBill({ name: "Rent", amount: 25_000, dueDay: 12, category: "housing" });
  b.saveGoal({ name: "Japan trip", target: 60_000, targetMonth: "2027-05" });
  return b;
}

test("a fresh database has the starter categories and default settings", () => {
  const b = fresh();
  const cats = b.listCategories();
  assert.equal(cats.length, 16);
  assert.deepEqual(cats.slice(0, 2).map((c) => [c.name, c.group]), [["Housing", "needs"], ["Groceries", "needs"]]);
  assert.deepEqual(b.getSettings(), { currency: "USD", locale: "en-US", onboarded: false });
});

test("settings validate currency and locale", () => {
  const b = fresh();
  assert.equal(b.updateSettings({ currency: "eur" }).currency, "EUR");
  assert.throws(() => b.updateSettings({ currency: "XYZ1" }), UserError);
  assert.throws(() => b.updateSettings({ locale: "not a locale!!" }), UserError);
});

test("plan_month apply balances the month and marks it auto", () => {
  const b = setUp();
  const plan = b.planMonth("2026-12", { apply: true });
  assert.equal(plan.applied, true);
  assert.equal(plan.unassigned, 0);
  const rent = plan.lines.find((l) => l.name === "Housing")!;
  assert.equal(rent.amount, 25_000);
  // 60,000 over Dec..May = 6 months -> 10,000 a month.
  assert.equal(plan.lines.find((l) => l.name === "Japan trip")!.amount, 10_000);

  const o = b.getOverview("2026-12");
  assert.equal(o.planned, 80_000);
  assert.equal(o.unassigned, 0);
  assert.equal(o.plan.source, "auto");
  assert.equal(o.currency, "INR");
});

test("overview tracks spending, income, uncategorised money and the daily allowance", () => {
  const b = setUp();
  b.planMonth("2026-12", { apply: true });
  b.addTransaction({ amount: 1_200, payee: "Big Bazaar", category: "groceries", date: "2026-12-03" });
  b.addTransaction({ amount: 80_000, type: "income", payee: "Employer", category: "Housing" });
  b.addTransaction({ amount: 300, payee: "Unknown" });
  const o = b.getOverview("2026-12");
  assert.equal(o.income.received, 80_000);
  assert.equal(o.uncategorized, 300);
  assert.equal(o.spent, 1_500);
  const groceries = o.categories.find((c) => c.name === "Groceries")!;
  assert.equal(groceries.spent, 1_200);
  assert.equal(o.groups.needs.spent, 1_200);
  assert.equal(o.pace.isCurrentMonth, true);
  assert.equal(o.pace.daysLeft, 22, "10 Dec to 31 Dec inclusive");
  assert.ok(o.pace.dailyAllowance! > 0);
  const income = b.listTransactions({ type: "income" })[0];
  assert.equal(income.category, null, "income is never categorised");
});

test("money moved into a goal's category counts toward the goal and the next plan", () => {
  const b = setUp();
  b.addTransaction({ amount: 10_000, category: "Japan trip", payee: "Savings transfer", date: "2026-12-01" });
  const goal = b.listGoals()[0];
  assert.equal(goal.saved, 10_000);
  assert.equal(goal.remaining, 50_000);
  assert.equal(goal.monthsLeft, 6);
  // January plan: 50,000 left over Jan..May = 5 months.
  const jan = b.planMonth("2027-01");
  assert.equal(jan.lines.find((l) => l.name === "Japan trip")!.amount, 10_000);
  assert.equal(jan.applied, false);
  assert.equal(b.getOverview("2027-01").planned, 0, "a draft changes nothing");
});

test("insights flag overspending, upcoming bills and goals behind schedule", () => {
  const b = setUp();
  b.setBudgets("2026-12", [{ category: "Dining out", amount: 1_000 }, { category: "Japan trip", amount: 2_000 }]);
  b.addTransaction({ amount: 1_500, category: "Dining out", date: "2026-12-05" });
  const insights = b.getInsights("2026-12");
  const texts = insights.items.map((i) => i.text);
  assert.ok(texts.some((t) => t.startsWith("Dining out is") && t.includes("over its")), texts.join("\n"));
  assert.deepEqual(insights.upcomingBills.map((u) => [u.name, u.dueDate]), [["Rent", "2026-12-12"]]);
  assert.ok(insights.items.some((i) => i.kind === "goal" && i.tone === "warn"), "Japan trip needs 10,000 but 2,000 is planned");
  assert.equal(insights.topSpending[0].category, "Dining out");
});

test("set_budgets replace zeroes unlisted categories and keeps the note", () => {
  const b = setUp();
  b.planMonth("2026-12", { apply: true });
  const o = b.setBudgets("2026-12", [{ category: "Housing", amount: 25_000 }], { replace: true, source: "claude", note: "Just rent." });
  assert.equal(o.planned, 25_000);
  assert.equal(o.plan.source, "claude");
  assert.equal(o.plan.note, "Just rent.");
});

test("tools validate input and explain mistakes", () => {
  const b = setUp();
  assert.throws(() => runTool(b, "get_budget_overview", { month: "Dec 2026" }), /Use YYYY-MM/);
  assert.throws(() => runTool(b, "add_transaction", { amount: 10, category: "Pets" }), /no category "Pets". Categories: Housing, Groceries/);
  assert.throws(() => runTool(b, "nope", {}), UserError);
  const t = runTool(b, "add_transaction", { amount: 42.5, category: "groceries" }) as { category: string; date: string };
  assert.equal(t.category, "Groceries");
  assert.equal(t.date, "2026-12-10");
  const edited = runTool(b, "update_transaction", { id: 1, category: null }) as { category: string | null };
  assert.equal(edited.category, null);
  // Every tool has a unique name and a description Claude can use.
  assert.equal(new Set(TOOLS.map((t) => t.name)).size, TOOLS.length);
  for (const t of TOOLS) assert.ok(t.description.length > 40, t.name);
});

test("goals adopt an existing savings category; deleting a goal keeps its category", () => {
  const b = fresh();
  const goal = b.saveGoal({ name: "emergency fund", target: 5_000 });
  const category = b.category("Emergency fund");
  assert.equal(goal.categoryId, category.id);
  assert.equal(category.isGoal, true);
  assert.throws(() => b.saveGoal({ name: "Groceries", target: 100 }), /already a needs category/);
  b.deleteSetupItem("goal", goal.id);
  assert.equal(b.category("Emergency fund").isGoal, false);
});

test("eraseAll starts over", () => {
  const b = setUp();
  b.addTransaction({ amount: 5, category: "Gifts" });
  b.eraseAll();
  assert.equal(b.listTransactions().length, 0);
  assert.equal(b.listIncomes().length, 0);
  assert.equal(b.listCategories().length, 16);
  assert.equal(b.getSettings().onboarded, false);
});

test("memories: saved once, forgotten by id, erased with everything else", () => {
  const b = fresh();
  const first = b.remember("  Paid on the 1st ");
  assert.equal(first.text, "Paid on the 1st");
  assert.equal(b.remember("paid on the 1st").id, first.id, "the same fact is not saved twice");
  assert.throws(() => b.remember("   "), UserError);
  assert.deepEqual(b.forget(first.id), { forgotten: "Paid on the 1st" });
  assert.throws(() => b.forget(first.id), /no memory/);
  b.remember("Saving for a bike");
  b.eraseAll();
  assert.equal(b.listMemories().length, 0);
});
