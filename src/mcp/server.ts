import fs from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { MONTH_RE } from "../shared/dates.ts";
import { Budget, UserError } from "../server/budget.ts";
import { DB_PATH } from "../server/config.ts";
import { openDb } from "../server/db.ts";
import { TOOLS, runTool } from "../server/tools.ts";

// Budget Buddy as an MCP server over stdio, for Claude Desktop and Claude Code.
// stdout belongs to the protocol: log to stderr only.

const { version } = JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };

const instructions = `Budget Buddy is the user's local monthly budget planner: income, recurring bills, savings goals, categories (needs, wants, savings, debt), monthly plans and transactions.
Amounts are in the user's currency, in major units (12.50, not cents).
Start with get_budget_overview, or get_setup before changing income, bills, goals or categories.
To plan a month: draft it with plan_month, explain the plan and its trade-offs, and save it with set_budgets (source "claude", the reasoning in note) once the user agrees.
Money moved into a savings goal is an expense in that goal's category.
The user can ask you to remember lasting preferences or facts: save them with remember, check list_memories at the start of a budgeting conversation, and remove outdated ones with forget. Buddy in the app reads the same memories.
Confirm with the user before deleting anything or replacing a month's plan.`;

const db = openDb(DB_PATH);
const budget = new Budget(db);
const server = new McpServer({ name: "budget-buddy", version }, { instructions });

for (const t of TOOLS) {
  server.registerTool(
    t.name,
    {
      title: t.title,
      description: t.description,
      inputSchema: t.input,
      annotations: { readOnlyHint: t.hints.readOnly, destructiveHint: t.hints.destructive ?? false, openWorldHint: false },
    },
    (args: unknown) => {
      try {
        return { content: [{ type: "text" as const, text: JSON.stringify(runTool(budget, t.name, args)) }] };
      } catch (err) {
        if (err instanceof UserError) return { content: [{ type: "text" as const, text: err.message }], isError: true };
        throw err;
      }
    },
  );
}

const monthArg = { month: z.string().regex(MONTH_RE, "Use YYYY-MM").optional().describe("Month as YYYY-MM. Defaults to the current month.") };
const userPrompt = (text: string) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text } }] });
const forMonth = (month?: string) => (month ? `for ${month}` : "for the current month");

server.registerPrompt(
  "plan_my_month",
  { title: "Plan my month", description: "Draft a monthly budget, explain it, and save it once you agree.", argsSchema: monthArg },
  ({ month }) =>
    userPrompt(
      `Help me plan my budget ${forMonth(month)}. Read get_setup, get_insights and get_budget_overview${month ? ` (month ${month})` : ""}, then draft a plan with plan_month. Briefly explain the trade-offs you made. Ask me before saving it with set_budgets (source "claude", your reasoning in note).`,
    ),
);

server.registerPrompt(
  "monthly_review",
  { title: "Monthly review", description: "Review a month against its plan.", argsSchema: monthArg },
  ({ month }) =>
    userPrompt(
      `Review my budget ${forMonth(month)} against the plan. Use get_budget_overview and get_insights${month ? ` (month ${month})` : ""}. Tell me what went well, what overspent, and give three specific changes for next month.`,
    ),
);

let closed = false;
function shutdown(code: number): never {
  if (!closed) {
    closed = true;
    try {
      db.close();
    } catch (err) {
      console.error("Closing the database failed:", err);
    }
  }
  process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
process.stdin.on("close", () => shutdown(0));

await server.connect(new StdioServerTransport());
console.error(`budget-buddy MCP server ready (${DB_PATH})`);
