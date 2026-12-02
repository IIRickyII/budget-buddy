import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { ImportRow } from "../../shared/api.ts";
import type { Budget } from "../budget.ts";
import { MODELS } from "../../shared/models.ts";

const BATCH = 200;

const SYSTEM = `You file bank transactions under budget categories. For each numbered row choose exactly one category name from the list, spelled exactly as given, or null when none clearly fits. Do not invent categories.`;

const Answer = z.object({ rows: z.array(z.object({ row: z.number().int(), category: z.string().nullable() })) });

type Row = Pick<ImportRow, "payee" | "note" | "amount">;

/** Haiku picks a category name per row; unknown names become null. Throws on API errors. */
export async function categorizeWithClaude(client: Anthropic, categories: string[], rows: Row[]): Promise<(string | null)[]> {
  const byName = new Map(categories.map((c) => [c.toLowerCase(), c]));
  const result: (string | null)[] = rows.map(() => null);
  for (let from = 0; from < rows.length; from += BATCH) {
    const batch = rows.slice(from, from + BATCH);
    const lines = batch.map((r, i) => `${i}. ${r.payee || "(no payee)"} | ${r.amount.toFixed(2)}${r.note ? ` | ${r.note}` : ""}`).join("\n");
    const res = await client.messages.parse({
      model: MODELS.quick,
      max_tokens: 8000,
      system: SYSTEM,
      messages: [{ role: "user", content: `Categories: ${JSON.stringify(categories)}\n\nRows:\n${lines}` }],
      output_config: { format: zodOutputFormat(Answer), effort: "low" },
    });
    for (const a of res.parsed_output?.rows ?? []) {
      if (a.row >= 0 && a.row < batch.length && a.category) result[from + a.row] = byName.get(a.category.toLowerCase()) ?? null;
    }
  }
  return result;
}

const KEYWORDS: [category: string, words: RegExp][] = [
  ["Transport", /\b(uber|ola|lyft|taxi|cab|metro|bus|train|rail|fuel|petrol|diesel|gas station|shell|parking|toll)\b/i],
  ["Groceries", /\b(grocer\w*|supermarket|bazaar|mart|walmart|kroger|tesco|aldi|lidl|whole foods|bigbasket|blinkit|zepto|costco)\b/i],
  ["Dining out", /\b(restaurant|cafe|coffee|starbucks|mcdonald\w*|pizza|burger|kfc|swiggy|zomato|doordash|deliveroo|bar|diner)\b/i],
  ["Subscriptions", /\b(netflix|spotify|prime|hotstar|disney|youtube|icloud|subscription|hulu)\b/i],
  ["Shopping", /\b(amazon|flipkart|myntra|ebay|etsy|ikea|zara|h&m|target|mall)\b/i],
  ["Health", /\b(pharmacy|chemist|clinic|hospital|doctor|dental|dentist|apollo|cvs|medical|lab)\b/i],
  ["Utilities", /\b(electric\w*|water|power|broadband|internet|wifi|utility|utilities|gas bill|bescom|airtel|jio)\b/i],
];

/** Without Claude: the category last used for the same payee, then a small keyword map; only existing categories. */
export function categorizeByRules(budget: Budget, rows: Row[]): (string | null)[] {
  const names = new Map(budget.listCategories().map((c) => [c.name.toLowerCase(), c.name]));
  return rows.map((r) => {
    const payee = r.payee.trim();
    if (!payee) return null;
    const used = budget.get<{ name: string }>(
      `SELECT c.name FROM transactions t JOIN categories c ON c.id = t.category_id
       WHERE lower(t.payee) = lower(?) AND c.archived = 0 ORDER BY t.date DESC, t.id DESC LIMIT 1`,
      payee,
    );
    if (used) return used.name;
    const text = `${payee} ${r.note}`;
    for (const [category, words] of KEYWORDS) if (words.test(text) && names.has(category.toLowerCase())) return names.get(category.toLowerCase())!;
    return null;
  });
}
