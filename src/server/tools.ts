import { z } from "zod";
import { DATE_RE, MONTH_RE } from "../shared/dates.ts";
import { GROUPS } from "../shared/types.ts";
import { Budget, UserError } from "./budget.ts";

// The one list of budget operations. The web app calls them over
// POST /api/tools/:name, the in-app assistant gets them as Claude tools, and
// the MCP server exposes them to Claude Desktop and Claude Code. Amounts are
// in major units of the user's currency.

const month = z.string().regex(MONTH_RE, "Use YYYY-MM, e.g. 2026-12");
const optionalMonth = month.optional().describe("Month as YYYY-MM. Defaults to the current month.");
const date = z.string().regex(DATE_RE, "Use YYYY-MM-DD");
const amount = z.number().min(0).max(1_000_000_000);
const positive = z.number().positive().max(1_000_000_000);
const id = z.number().int().positive();
const categoryRef = z
  .union([z.number().int().positive(), z.string().trim().min(1)])
  .describe("Category name (case-insensitive) or numeric id");
const group = z.enum(GROUPS).describe("needs: essentials; wants: lifestyle; savings: goals and saving; debt: loan and card payments");

export interface ToolDef<N extends string = string, S extends z.ZodObject = z.ZodObject, R = unknown> {
  name: N;
  title: string;
  description: string;
  input: S;
  /** readOnly: no writes. destructive: deletes or overwrites data. */
  hints: { readOnly: boolean; destructive?: boolean };
  /** false keeps the tool away from Buddy, the in-app chat. Nobody approves each of Buddy's calls, and text it reads (web results, imported descriptions) could ask for one, so deleting records stays a button in the app (and an MCP tool, where the client asks first). */
  chat?: false;
  run: (budget: Budget, input: z.output<S>) => R;
}

const tool = <const N extends string, S extends z.ZodObject, R>(def: ToolDef<N, S, R>) => def;

export const TOOLS = [
  tool({
    name: "get_budget_overview",
    title: "Budget overview",
    description:
      "The month at a glance: expected and received income, planned vs spent for every category and group (needs, wants, savings, debt), unassigned income, and how much is left per day for flexible spending. Start here for any question about the budget.",
    input: z.object({ month: optionalMonth }),
    hints: { readOnly: true },
    run: (b, i) => b.getOverview(i.month ?? b.currentMonth()),
  }),
  tool({
    name: "get_insights",
    title: "Budget insights",
    description:
      "Findings for a month in plain words: overspent or unbudgeted categories, categories spending too fast, bills due in the next 7 days, goals behind schedule, unassigned income, and spending above the recent average.",
    input: z.object({ month: optionalMonth }),
    hints: { readOnly: true },
    run: (b, i) => b.getInsights(i.month ?? b.currentMonth()),
  }),
  tool({
    name: "get_setup",
    title: "Budget setup",
    description:
      "The user's setup: currency and locale, income sources, recurring bills, savings goals (saved so far, months left, monthly amount needed) and every category with its group. Read it before planning or changing income, bills, goals or categories.",
    input: z.object({}),
    hints: { readOnly: true },
    run: (b) => b.getSetup(),
  }),
  tool({
    name: "list_transactions",
    title: "List transactions",
    description: "Transactions, newest first, filtered by month or date range, category, type or a search in payee and note. Returns at most `limit` rows (default 200).",
    input: z.object({
      month: month.optional().describe("YYYY-MM"),
      from: date.optional().describe("First date, YYYY-MM-DD"),
      to: date.optional().describe("Last date, YYYY-MM-DD"),
      category: categoryRef.optional(),
      uncategorized: z.boolean().optional().describe("Only expenses with no category"),
      search: z.string().max(100).optional().describe("Text to find in payee or note"),
      type: z.enum(["expense", "income"]).optional(),
      limit: z.number().int().min(1).max(1000).optional(),
    }),
    hints: { readOnly: true },
    run: (b, i) => b.listTransactions(i),
  }),
  tool({
    name: "add_transaction",
    title: "Add transaction",
    description:
      "Record money spent or received. Use type 'expense' for spending, and also for moving money into a savings goal (file it under the goal's category, which counts it toward the goal). Use 'income' for pay or other money received. The date defaults to today.",
    input: z.object({
      amount: positive.describe("Positive amount in the user's currency"),
      type: z.enum(["expense", "income"]).optional().describe("Defaults to expense"),
      payee: z.string().max(200).optional().describe("Who was paid or who paid, e.g. 'Whole Foods'"),
      category: categoryRef.optional().describe("Category name or id; leave out for income or if unknown"),
      date: date.optional().describe("YYYY-MM-DD; defaults to today"),
      note: z.string().max(500).optional(),
    }),
    hints: { readOnly: false },
    run: (b, i) => b.addTransaction(i),
  }),
  tool({
    name: "update_transaction",
    title: "Edit transaction",
    description: "Change fields of one transaction by id. Only the fields you pass change; pass category: null to make it uncategorised.",
    input: z.object({
      id,
      amount: positive.optional(),
      type: z.enum(["expense", "income"]).optional(),
      payee: z.string().max(200).optional(),
      category: categoryRef.nullable().optional(),
      date: date.optional(),
      note: z.string().max(500).optional(),
    }),
    hints: { readOnly: false },
    run: (b, i) => b.updateTransaction(i),
  }),
  tool({
    name: "delete_transaction",
    title: "Delete transaction",
    description: "Delete one transaction by id. Confirm with the user first unless they asked for it.",
    input: z.object({ id }),
    hints: { readOnly: false, destructive: true },
    chat: false,
    run: (b, i) => b.deleteTransaction(i.id),
  }),
  tool({
    name: "plan_month",
    title: "Draft a monthly plan",
    description:
      "Draft a zero-based plan with the built-in planner: bills first, then savings goals on schedule, then flexible categories from the user's recent averages (or 50/30/20 starter estimates), trimming wants if money is short and sending any leftover to savings. Returns every category with its amount, its current amount and the reason, plus warnings. apply: true saves it over the month's plan; otherwise nothing changes. Draft, then refine with set_budgets.",
    input: z.object({
      month: optionalMonth,
      apply: z.boolean().optional().describe("Save the draft as the month's plan. Defaults to false."),
    }),
    hints: { readOnly: false, destructive: true },
    run: (b, i) => b.planMonth(i.month ?? b.currentMonth(), { apply: i.apply }),
  }),
  tool({
    name: "set_budgets",
    title: "Set budget amounts",
    description:
      "Set planned amounts for one or more categories in a month. With replace: true, categories you leave out drop to zero, so use it to save a complete plan. Put the reasoning in note; the plan page shows it. Use source 'claude' when the plan is yours.",
    input: z.object({
      month,
      budgets: z
        .array(z.object({ category: categoryRef, amount: amount.describe("Planned amount for the month") }))
        .min(1)
        .max(200),
      replace: z.boolean().optional().describe("Zero every category not listed. Defaults to false."),
      source: z.enum(["auto", "claude", "manual"]).optional().describe("Who made the plan. Defaults to the current source, or manual."),
      note: z.string().max(2000).nullable().optional().describe("Why the plan looks the way it does, in a few sentences."),
    }),
    hints: { readOnly: false, destructive: true },
    run: (b, i) => b.setBudgets(i.month, i.budgets, { replace: i.replace, source: i.source, note: i.note }),
  }),
  tool({
    name: "set_month_income",
    title: "Set a month's income",
    description: "Override expected income for one month, e.g. a bonus or unpaid leave. Pass amount: null to go back to the sum of the income sources.",
    input: z.object({ month, amount: amount.nullable() }),
    hints: { readOnly: false },
    run: (b, i) => b.setMonthIncome(i.month, i.amount),
  }),
  tool({
    name: "save_income",
    title: "Save an income source",
    description: "Add an income source (no id) or change one (with id). amount is the monthly take-home amount.",
    input: z.object({ id: id.optional(), name: z.string().min(1).max(60), amount: amount, active: z.boolean().optional() }),
    hints: { readOnly: false },
    run: (b, i) => b.saveIncome(i),
  }),
  tool({
    name: "save_bill",
    title: "Save a recurring bill",
    description: "Add a monthly bill (no id) or change one (with id): rent, utilities, subscriptions, loan instalments. The planner always funds bills first.",
    input: z.object({
      id: id.optional(),
      name: z.string().min(1).max(60),
      amount: amount.describe("Monthly amount"),
      dueDay: z.number().int().min(1).max(31).describe("Day of the month it is due"),
      category: categoryRef,
      active: z.boolean().optional(),
    }),
    hints: { readOnly: false },
    run: (b, i) => b.saveBill(i),
  }),
  tool({
    name: "save_goal",
    title: "Save a savings goal",
    description:
      "Add a savings goal (no id) or change one (with id). A new goal gets a savings category of the same name; money recorded there as expenses counts toward it.",
    input: z.object({
      id: id.optional(),
      name: z.string().min(1).max(60),
      target: positive.describe("Total to save"),
      targetMonth: month.nullable().optional().describe("Deadline as YYYY-MM, or null for none"),
      startingAmount: amount.optional().describe("Already saved before tracking started"),
      active: z.boolean().optional(),
    }),
    hints: { readOnly: false },
    run: (b, i) => b.saveGoal(i),
  }),
  tool({
    name: "save_category",
    title: "Save a category",
    description: "Add a category (no id), or rename, regroup, archive or restore one (with id). Archive instead of deleting so history is kept.",
    input: z.object({ id: id.optional(), name: z.string().min(1).max(60), group, archived: z.boolean().optional() }),
    hints: { readOnly: false },
    run: (b, i) => b.saveCategory(i),
  }),
  tool({
    name: "list_memories",
    title: "Saved memories",
    description: "What the user asked Buddy to remember across chats (preferences, plans, facts about their money), with ids.",
    input: z.object({}),
    hints: { readOnly: true },
    run: (b) => b.listMemories(),
  }),
  tool({
    name: "remember",
    title: "Remember something",
    description:
      "Save a lasting fact or preference so it is remembered in future chats, e.g. 'Paid on the 1st', 'Wants dining out under 5,000 a month', 'Car insurance renews in March'. Write it briefly in plain words. Don't save one-off spending (record a transaction instead) or account numbers, passwords or other identifiers.",
    input: z.object({ fact: z.string().trim().min(1).max(300).describe("The fact, in one short sentence") }),
    hints: { readOnly: false },
    run: (b, i) => b.remember(i.fact),
  }),
  tool({
    name: "forget",
    title: "Forget a memory",
    description: "Delete a saved memory by id, when it is out of date or the user asks.",
    input: z.object({ id }),
    hints: { readOnly: false, destructive: true },
    run: (b, i) => b.forget(i.id),
  }),
  tool({
    name: "delete_setup_item",
    title: "Delete an income, bill or goal",
    description: "Delete an income source, bill or goal by id. A deleted goal's category and history stay. Confirm with the user first unless they asked for it.",
    input: z.object({ kind: z.enum(["income", "bill", "goal"]), id }),
    hints: { readOnly: false, destructive: true },
    chat: false,
    run: (b, i) => b.deleteSetupItem(i.kind, i.id),
  }),
];

export type Tool = (typeof TOOLS)[number];
export type ToolName = Tool["name"];
type ToolNamed<N extends ToolName> = Extract<Tool, { name: N }>;
/** What a caller sends (optional fields may be left out). */
export type ToolInput<N extends ToolName> = z.input<ToolNamed<N>["input"]>;
export type ToolOutput<N extends ToolName> = ReturnType<ToolNamed<N>["run"]>;

export function findTool(name: string): Tool | undefined {
  return TOOLS.find((t) => t.name === name);
}

/** Validate the input and run the tool. Bad input and bad references throw UserError with a readable message. */
export function runTool(budget: Budget, name: string, input: unknown): unknown {
  const tool = findTool(name);
  if (!tool) throw new UserError(`There is no tool called "${name}".`);
  const parsed = tool.input.safeParse(input ?? {});
  if (!parsed.success) throw new UserError(`Invalid input for ${name}:\n${z.prettifyError(parsed.error)}`);
  return (tool.run as (b: Budget, i: unknown) => unknown)(budget, parsed.data);
}
