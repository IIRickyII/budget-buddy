import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { ChatEvent, ImportPreview, ImportRow } from "../../shared/api.ts";
import { DATE_RE, MONTH_RE } from "../../shared/dates.ts";
import { Budget, UserError } from "../budget.ts";
import type { Platform } from "../platform.ts";
import { parseCsv, MAX_CSV_ROWS } from "../importer.ts";
import { runChat } from "./chat.ts";
import { anthropicClient, asUserError, claudeStatus, verifyKey } from "./client.ts";
import { categorizeByRules, categorizeWithClaude } from "./categorize.ts";
import { loadConversation, newConversation, toTurns } from "./conversations.ts";
import { draftPlan } from "./plan.ts";


const NOT_CONNECTED = "Connect Claude in Settings first.";

const KeyBody = z.object({ apiKey: z.string().trim().min(1, "Paste your Anthropic API key.").max(500) });
const PlanBody = z.object({ month: z.string().regex(MONTH_RE, "Use YYYY-MM, e.g. 2026-12"), note: z.string().max(1000).optional() });
const ChatBody = z.object({ message: z.string().trim().min(1, "Type a message.").max(4000), month: z.string().regex(MONTH_RE).optional() });
const PreviewBody = z.object({ csv: z.string().min(1, "The file is empty.") });
const CommitBody = z.object({
  rows: z
    .array(
      z.object({
        date: z.string().regex(DATE_RE),
        amount: z.number().positive().max(1_000_000_000),
        type: z.enum(["expense", "income"]),
        payee: z.string().max(200),
        category: z.string().nullable(),
        note: z.string().max(500),
      }),
    )
    .min(1, "There is nothing to import.")
    .max(MAX_CSV_ROWS),
});

/** Routes mounted under /api: /claude/key, /claude/plan, /chat, /import/preview, /import/commit. */
export function aiRoutes(budget: Budget, platform: Platform): Hono {
  const routes = new Hono();
  let busy = false; // one chat turn at a time

  routes.put("/claude/key", async (c) => {
    const { apiKey } = KeyBody.parse(await c.req.json());
    await verifyKey(platform, apiKey);
    await platform.keys.set(apiKey);
    return c.json(claudeStatus(platform));
  });

  routes.delete("/claude/key", async (c) => {
    await platform.keys.clear();
    return c.json(claudeStatus(platform));
  });

  routes.post("/claude/plan", async (c) => {
    const { month, note } = PlanBody.parse(await c.req.json());
    const client = anthropicClient(platform);
    if (!client) throw new UserError(NOT_CONNECTED);
    try {
      return c.json(await draftPlan(budget, client, month, note));
    } catch (err) {
      return asUserError(err);
    }
  });

  routes.get("/chat", (c) => c.json({ turns: toTurns(loadConversation(budget).messages) }));

  routes.delete("/chat", (c) => {
    if (busy) return c.json({ error: "Buddy is answering right now. Wait for it to finish." }, 409);
    newConversation(budget);
    return c.json({ ok: true });
  });

  routes.post("/chat", async (c) => {
    const { message, month } = ChatBody.parse(await c.req.json());
    const client = anthropicClient(platform);
    if (!client) throw new UserError(NOT_CONNECTED);
    if (busy) return c.json({ error: "Buddy is still answering your last message." }, 409);
    busy = true;
    return streamSSE(c, async (stream) => {
      const controller = new AbortController();
      stream.onAbort(() => controller.abort());
      let writes = Promise.resolve();
      const emit = (event: ChatEvent) => {
        writes = writes.then(() => stream.writeSSE({ data: JSON.stringify(event) })).catch(() => controller.abort());
      };
      try {
        await runChat({ budget, client, message, month, signal: controller.signal, emit });
      } finally {
        busy = false;
        await writes;
      }
    });
  });

  routes.post("/import/preview", async (c) => {
    const { csv } = PreviewBody.parse(await c.req.json());
    const parsed = parseCsv(csv, budget.getSettings().locale);
    const names = new Map(budget.listCategories().map((cat) => [cat.name.toLowerCase(), cat.name]));
    // Keep a category the file already names if it exists in the budget; otherwise let the categoriser choose.
    const rows: ImportRow[] = parsed.rows.map((r) => ({ ...r, category: r.category ? (names.get(r.category.toLowerCase()) ?? null) : null }));
    const todo = rows.flatMap((r, i) => (r.type === "expense" && !r.category ? [i] : []));
    let categorizedBy: ImportPreview["categorizedBy"] = "rules";
    let picks: (string | null)[] | undefined;
    const client = anthropicClient(platform);
    if (client && todo.length) {
      try {
        picks = await categorizeWithClaude(client, [...names.values()], todo.map((i) => rows[i]!));
        categorizedBy = "claude";
      } catch (err) {
        console.error("Claude categorising failed; using rules instead.", err);
      }
    }
    picks ??= categorizeByRules(budget, todo.map((i) => rows[i]!));
    todo.forEach((rowIndex, k) => (rows[rowIndex]!.category = picks[k] ?? null));
    return c.json({ rows, skipped: parsed.skipped, categorizedBy, dateFormat: parsed.dateFormat } satisfies ImportPreview);
  });

  routes.post("/import/commit", async (c) => {
    const { rows } = CommitBody.parse(await c.req.json());
    return c.json({ added: budget.addTransactions(rows.map((r) => ({ ...r, payee: r.payee, category: r.type === "income" ? null : r.category }))) });
  });

  return routes;
}
