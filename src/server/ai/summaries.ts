import { TOOLS } from "../tools.ts";

const num = (v: unknown) => (typeof v === "number" ? v.toFixed(2) : String(v));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

function monthName(month: unknown): string {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString("en-US", { month: "long" }) : "this month";
}

/** A short human line for a finished tool call. `input` is what Claude sent, `output` the parsed result (or the error text). */
export function summarizeTool(name: string, input: unknown, output: unknown, ok: boolean): string {
  const i = obj(input);
  const o = obj(output);
  const title = TOOLS.find((t) => t.name === name)?.title ?? (name === "research_web" ? "Web research" : name);
  if (!ok) return `${title} failed: ${typeof output === "string" ? output.replace(/^Error:\s*/, "") : "see the details in the chat"}`;
  switch (name) {
    case "add_transaction": {
      const verb = o.type === "income" ? "Recorded income" : "Added";
      return `${verb} ${num(o.amount)}${o.payee ? ` ${o.type === "income" ? "from" : "at"} ${o.payee}` : ""}${o.category ? ` to ${o.category}` : ""}`;
    }
    case "update_transaction":
      return `Updated transaction ${o.id ?? i.id}`;
    case "delete_transaction":
      return `Deleted transaction ${i.id}`;
    case "get_budget_overview":
      return `Read ${monthName(o.month ?? i.month)}'s budget`;
    case "get_insights":
      return `Checked ${monthName(o.month ?? i.month)}'s insights`;
    case "get_setup":
      return "Read your setup";
    case "list_transactions":
      return `Looked up ${Array.isArray(output) ? output.length : "your"} transactions`;
    case "plan_month":
      return i.apply ? `Saved the ${monthName(o.month ?? i.month)} plan` : `Drafted the ${monthName(o.month ?? i.month)} plan`;
    case "set_budgets":
      return `Updated ${Array.isArray(i.budgets) ? i.budgets.length : ""} budget amounts for ${monthName(i.month)}`.replace("  ", " ");
    case "remember":
      return `Remembered: ${String(o.text ?? i.fact ?? "")}`;
    case "forget":
      return `Forgot: ${String(o.forgotten ?? `memory ${i.id}`)}`;
    case "list_memories":
      return "Checked what it remembers";
    case "research_web":
      return `Searched the web: ${String(i.question ?? "").slice(0, 80)}`;
    default:
      return title;
  }
}
