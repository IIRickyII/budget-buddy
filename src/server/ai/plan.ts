import type Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { AiPlan } from "../../shared/api.ts";
import { addMonths } from "../../shared/dates.ts";
import type { PlanLine } from "../../shared/types.ts";
import { Budget, UserError } from "../budget.ts";
import { MODELS } from "../../shared/models.ts";

const SYSTEM = `You are the planner inside Budget Buddy, a monthly budget app. You draft one month's plan, category by category.

Rules:
- Zero-based: the amounts must add up to the month's expected income, exactly.
- Fund every bill fully. Never plan a bill's category below its bills.
- Keep savings goals on schedule when the money allows; if not, say which goal slips and by how much.
- Use the history: base flexible categories on what the user actually spent, and say where you cut or raised and why.
- Respect the user's note above everything except the first two rules.
- The 50/30/20 split (needs/wants/savings and debt) is a guide, not a target.
- Use only category names from the setup, spelled exactly. Amounts are in the user's currency, in major units.
- Each reason is one short sentence. The rationale is two to four sentences. Tips are concrete and few.
- Put any caveat the user should know in warnings.`;

const PlanSchema = z.object({
  lines: z.array(z.object({ category: z.string(), amount: z.number(), reason: z.string() })),
  rationale: z.string(),
  tips: z.array(z.string()),
  warnings: z.array(z.string()),
});

export async function draftPlan(budget: Budget, client: Anthropic, month: string, note?: string): Promise<AiPlan> {
  const overview = budget.getOverview(month);
  const history = [-1, -2, -3].map((n) => {
    const m = addMonths(month, n);
    return { month: m, categories: budget.getOverview(m).categories.map((c) => ({ name: c.name, planned: c.planned, spent: c.spent })) };
  });
  const context = {
    month,
    setup: budget.getSetup(),
    overview,
    insights: budget.getInsights(month),
    lastThreeMonthsPlannedVsSpent: history,
    builtInPlannerDraft: budget.planMonth(month),
  };
  const response = await client.beta.messages.parse({
    model: MODELS.planner,
    max_tokens: 16000,
    system: SYSTEM,
    messages: [{ role: "user", content: `Draft the plan for ${month}.\n\nUser's note: ${note?.trim() || "(none)"}\n\nData:\n${JSON.stringify(context)}` }],
    output_config: { format: betaZodOutputFormat(PlanSchema), effort: "high" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  });
  if (response.stop_reason === "refusal") throw new UserError("Claude declined to draft this plan.");
  const out = response.parsed_output;
  if (!out) throw new UserError("Claude's plan could not be read. Try again.");

  const active = budget.listCategories();
  const byName = new Map(active.map((c) => [c.name.toLowerCase(), c]));
  const current = new Map(overview.categories.map((c) => [c.categoryId, c.planned]));
  const warnings = [...out.warnings];
  const planned = new Map<number, PlanLine>();
  for (const l of out.lines) {
    const c = byName.get(l.category.trim().toLowerCase());
    if (!c) warnings.push(`Claude suggested "${l.category}", which is not one of your categories, so it was left out.`);
    else if (planned.has(c.id)) warnings.push(`Claude listed ${c.name} twice; the first entry was kept.`);
    else planned.set(c.id, { categoryId: c.id, name: c.name, group: c.group, amount: Math.max(0, Math.round(l.amount * 100) / 100), current: current.get(c.id) ?? 0, reason: l.reason });
  }
  const lines = active.map((c) => planned.get(c.id) ?? { categoryId: c.id, name: c.name, group: c.group, amount: 0, current: current.get(c.id) ?? 0, reason: "Not in Claude's plan" });

  const income = overview.income.expected;
  const total = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  if (Math.abs(total - income) > 0.005) {
    warnings.push(`Claude's plan adds up to ${total.toFixed(2)}, not your ${income.toFixed(2)} income (${total > income ? "over" : "under"} by ${Math.abs(total - income).toFixed(2)}). Adjust before saving.`);
  }
  return { month, income, lines, rationale: out.rationale, tips: out.tips, warnings };
}
