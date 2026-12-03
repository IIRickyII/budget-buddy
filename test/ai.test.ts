import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { ZodError } from "zod";
import type { AiPlan, ChatEvent, ChatTurn, ImportPreview } from "../src/shared/api.ts";
import { errorReply, jsonReply, startMock, streamReply } from "./helpers/mockAnthropic.ts";

// Never touch the real data folder: point it at a temp dir before any module that saves keys loads.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "budget-buddy-ai-"));
process.env.BUDGET_BUDDY_DATA_DIR = dataDir;
const mock = await startMock();
process.env.ANTHROPIC_BASE_URL = mock.url;
process.env.ANTHROPIC_API_KEY = "sk-env";

const { openDb } = await import("../src/server/db.ts");
const { Budget, UserError } = await import("../src/server/budget.ts");
const { aiRoutes } = await import("../src/server/ai/routes.ts");
const { anthropicClient, claudeStatus } = await import("../src/server/ai/client.ts");
const { nodePlatform } = await import("../src/server/platform-node.ts");
const platform = nodePlatform(4477);
const { categorizeByRules, categorizeWithClaude } = await import("../src/server/ai/categorize.ts");
const { draftPlan } = await import("../src/server/ai/plan.ts");

after(async () => {
  await mock.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function setup() {
  const budget = new Budget(openDb(":memory:"), () => new Date(2026, 11, 10, 12));
  budget.updateSettings({ currency: "INR", locale: "en-IN" });
  budget.saveIncome({ name: "Salary", amount: 80_000 });
  budget.saveBill({ name: "Rent", amount: 25_000, dueDay: 1, category: "Housing" });
  const app = new Hono();
  app.onError((err, c) => (err instanceof UserError || err instanceof ZodError ? c.json({ error: err.message }, 400) : c.json({ error: String(err) }, 500)));
  app.route("/api", aiRoutes(budget, platform));
  const call = (method: string, url: string, body?: unknown) =>
    app.request(`/api${url}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { budget, call };
}

async function chat(call: ReturnType<typeof setup>["call"], message: string): Promise<ChatEvent[]> {
  const res = await call("POST", "/chat", { message });
  assert.equal(res.status, 200);
  return (await res.text())
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as ChatEvent);
}

test("chat: logs a transaction through the tool loop and streams events", async () => {
  const { budget, call } = setup();
  const before = mock.messageCalls().length;
  mock.reply(
    streamReply([{ type: "tool_use", id: "toolu_1", name: "add_transaction", input: { amount: 450, payee: "Big Bazaar", category: "Groceries" } }], "tool_use"),
    streamReply([{ type: "text", text: "Logged it." }], "end_turn"),
  );
  const events = await chat(call, "Spent 450 at Big Bazaar");

  assert.deepEqual(
    events.map((e) => (e.type === "tool" ? `tool:${e.status}` : e.type)),
    ["tool:running", "tool:done", "text", "done"],
  );
  assert.equal(events[1]!.type === "tool" && events[1]!.summary, "Added 450.00 at Big Bazaar to Groceries");
  assert.equal(events[2]!.type === "text" && events[2]!.text, "Logged it.");

  const [tx] = budget.listTransactions({});
  assert.equal(tx!.amount, 450);
  assert.equal(tx!.payee, "Big Bazaar");
  assert.equal(tx!.category, "Groceries");

  const { turns } = (await (await call("GET", "/chat")).json()) as { turns: ChatTurn[] };
  assert.deepEqual(turns, [
    { role: "user", text: "Spent 450 at Big Bazaar", tools: [] },
    { role: "assistant", text: "Logged it.", tools: [{ name: "add_transaction", summary: "Added 450.00 at Big Bazaar to Groceries", ok: true }] },
  ]);

  const [first, second] = mock.messageCalls().slice(before);
  assert.equal(first!.body.model, "claude-sonnet-5-5");
  assert.equal(first!.body.stream, true);
  assert.match(first!.headers["anthropic-beta"] as string, /advisor-tool-2026-03-01/);
  const tools = first!.body.tools as { name: string; type?: string; model?: string }[];
  assert.equal(tools.find((t) => t.name === "advisor")?.model, "claude-opus-5-5");
  for (const name of ["research_web", "add_transaction", "get_budget_overview", "plan_month"]) assert.ok(tools.some((t) => t.name === name), name);
  for (const name of ["delete_transaction", "delete_setup_item"]) assert.ok(!tools.some((t) => t.name === name), `Buddy can't ${name}`);
  assert.equal("temperature" in first!.body, false);

  // The second call carries the tool result.
  const last = second!.body.messages.at(-1);
  assert.equal(last.role, "user");
  assert.equal(last.content[0].type, "tool_result");
  assert.equal(last.content[0].tool_use_id, "toolu_1");
  assert.ok(!last.content[0].is_error);
});

test("chat: a failing tool becomes an error result Claude can recover from", async () => {
  const { budget, call } = setup();
  const before = mock.messageCalls().length;
  mock.reply(
    streamReply([{ type: "tool_use", id: "toolu_2", name: "add_transaction", input: { amount: 10, category: "Nope" } }], "tool_use"),
    streamReply([{ type: "text", text: "That category does not exist." }], "end_turn"),
  );
  const events = await chat(call, "Spent 10 on nope");
  assert.deepEqual(events.map((e) => (e.type === "tool" ? `tool:${e.status}` : e.type)), ["tool:running", "tool:error", "text", "done"]);
  const result = mock.messageCalls()[before + 1]!.body.messages.at(-1).content[0];
  assert.equal(result.is_error, true);
  assert.match(JSON.stringify(result.content), /Nope/);
  assert.equal(budget.listTransactions({}).length, 0);
});

test("chat: an auth error gives a friendly event and leaves history unchanged", async () => {
  const { call } = setup();
  mock.reply(errorReply(401, "authentication_error", "invalid x-api-key"));
  const events = await chat(call, "hello");
  assert.deepEqual(events, [{ type: "error", message: "Anthropic did not accept the API key. Check it in Settings." }]);
  const { turns } = (await (await call("GET", "/chat")).json()) as { turns: ChatTurn[] };
  assert.deepEqual(turns, []);
  // The busy flag was released: the next message works.
  mock.reply(streamReply([{ type: "text", text: "Hi!" }], "end_turn"));
  assert.deepEqual((await chat(call, "hello again")).map((e) => e.type), ["text", "done"]);
});

test("chat: a refusal is reported and not stored", async () => {
  const { call } = setup();
  mock.reply(streamReply([], "refusal"));
  const events = await chat(call, "something odd");
  assert.equal(events.at(-1)!.type, "error");
  assert.deepEqual(((await (await call("GET", "/chat")).json()) as { turns: ChatTurn[] }).turns, []);
});

test("chat: DELETE starts a new conversation; chat without Claude connected is a 400", async () => {
  const { budget, call } = setup();
  mock.reply(streamReply([{ type: "text", text: "Hi" }], "end_turn"));
  await chat(call, "hi");
  assert.equal(((await (await call("GET", "/chat")).json()) as { turns: ChatTurn[] }).turns.length, 2);
  assert.equal((await call("DELETE", "/chat")).status, 200);
  assert.deepEqual(((await (await call("GET", "/chat")).json()) as { turns: ChatTurn[] }).turns, []);
  assert.equal(budget.get<{ n: number }>("SELECT count(*) AS n FROM conversations")!.n, 1, "the old chat is deleted, not kept in the budget file");

  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const res = await call("POST", "/chat", { message: "hi" });
    assert.equal(res.status, 400);
    assert.match(((await res.json()) as { error: string }).error, /Connect Claude in Settings first/);
  } finally {
    process.env.ANTHROPIC_API_KEY = saved;
  }
});

test("chat: a chat past the size limit asks for a new chat instead of calling Claude", async () => {
  const { budget, call } = setup();
  const { MAX_CONVERSATION_CHARS } = await import("../src/server/ai/conversations.ts");
  const long = JSON.stringify([
    { role: "user", content: "x".repeat(MAX_CONVERSATION_CHARS) },
    { role: "assistant", content: "ok" },
  ]);
  budget.run("INSERT INTO conversations (messages) VALUES (?)", long);
  const before = mock.messageCalls().length;
  const events = await chat(call, "one more thing");
  assert.equal(events.at(-1)!.type, "error");
  assert.match((events.at(-1) as { message: string }).message, /Start a new chat/);
  assert.equal(mock.messageCalls().length, before, "nothing was sent to Claude");
});

test("claude key: bad key rejected, good key saved, delete clears it", async () => {
  const { call } = setup();
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    assert.deepEqual(claudeStatus(platform).source, "none");
    assert.equal(anthropicClient(platform), null);
    const bad = await call("PUT", "/claude/key", { apiKey: "sk-bad" });
    assert.equal(bad.status, 400);
    assert.equal(((await bad.json()) as { error: string }).error, "Anthropic did not accept this key.");
    assert.equal(claudeStatus(platform).source, "none");

    const good = await call("PUT", "/claude/key", { apiKey: "sk-good" });
    assert.equal(((await good.json()) as { source: string }).source, "saved");
    assert.ok(anthropicClient(platform));
    assert.ok(fs.existsSync(path.join(dataDir, "secrets.json")));

    const gone = await call("DELETE", "/claude/key");
    assert.equal(((await gone.json()) as { connected: boolean }).connected, false);
  } finally {
    process.env.ANTHROPIC_API_KEY = saved;
  }
});

test("plan: maps Claude's lines, fills missing categories and warns when the total is off", async () => {
  const { budget, call } = setup();
  const before = mock.messageCalls().length;
  mock.reply(
    jsonReply(
      JSON.stringify({
        lines: [
          { category: "housing", amount: 25000, reason: "Rent in full." },
          { category: "Groceries", amount: 9000, reason: "Close to your average." },
          { category: "Crypto", amount: 5000, reason: "Not a category." },
        ],
        rationale: "Bills first.",
        tips: ["Review subscriptions."],
        warnings: ["Claude's own caveat."],
      }),
    ),
  );
  const res = await call("POST", "/claude/plan", { month: "2026-12", note: "Keep dining low" });
  assert.equal(res.status, 200);
  const plan = (await res.json()) as AiPlan;

  assert.equal(plan.income, 80_000);
  assert.equal(plan.lines.length, budget.listCategories().length);
  assert.deepEqual(plan.lines.slice(0, 2).map((l) => [l.name, l.group, l.amount, l.current, l.reason]), [
    ["Housing", "needs", 25000, 0, "Rent in full."],
    ["Groceries", "needs", 9000, 0, "Close to your average."],
  ]);
  const utilities = plan.lines.find((l) => l.name === "Utilities")!;
  assert.deepEqual([utilities.amount, utilities.reason], [0, "Not in Claude's plan"]);
  assert.ok(plan.warnings.some((w) => w.includes('"Crypto"')));
  assert.ok(plan.warnings.some((w) => w.includes("adds up to 34000.00, not your 80000.00")));
  assert.ok(plan.warnings.includes("Claude's own caveat."));
  assert.equal(plan.rationale, "Bills first.");

  const req = mock.messageCalls()[before]!;
  assert.equal(req.body.model, "claude-opus-5-5");
  assert.equal(req.body.output_config.effort, "high");
  assert.equal(req.body.output_config.format.type, "json_schema");
  assert.match(req.body.messages[0].content, /Keep dining low/);
  assert.match(req.body.messages[0].content, /builtInPlannerDraft/);
});

test("plan: a balanced plan has no total warning; no client is a 400", async () => {
  const { budget, call } = setup();
  mock.reply(jsonReply(JSON.stringify({ lines: [{ category: "Housing", amount: 80000, reason: "All of it." }], rationale: "x", tips: [], warnings: [] })));
  const plan = await draftPlan(budget, anthropicClient(platform)!, "2026-12");
  assert.deepEqual(plan.warnings, []);

  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const res = await call("POST", "/claude/plan", { month: "2026-12" });
    assert.equal(res.status, 400);
    assert.match(((await res.json()) as { error: string }).error, /Connect Claude in Settings first/);
  } finally {
    process.env.ANTHROPIC_API_KEY = saved;
  }
});

test("categorize: Claude picks existing names only; rules fall back to payee history then keywords", async () => {
  const { budget } = setup();
  const names = budget.listCategories().map((c) => c.name);
  mock.reply(jsonReply(JSON.stringify({ rows: [{ row: 0, category: "groceries" }, { row: 1, category: "Bogus" }, { row: 2, category: null }] })));
  const before = mock.messageCalls().length;
  const rows = [
    { payee: "Big Bazaar", note: "", amount: 450 },
    { payee: "Mystery", note: "", amount: 5 },
    { payee: "x", note: "", amount: 1 },
  ];
  assert.deepEqual(await categorizeWithClaude(anthropicClient(platform)!, names, rows), ["Groceries", null, null]);
  assert.equal(mock.messageCalls()[before]!.body.model, "claude-haiku-5-5");
  assert.equal(mock.messageCalls()[before]!.body.output_config.effort, "low");

  budget.addTransaction({ amount: 20, payee: "Corner Shop", category: "Shopping", date: "2026-11-30" });
  assert.deepEqual(
    categorizeByRules(budget, [
      { payee: "corner shop", note: "", amount: 1 },
      { payee: "UBER TRIP", note: "", amount: 1 },
      { payee: "Netflix", note: "", amount: 1 },
      { payee: "Unknown Ltd", note: "", amount: 1 },
      { payee: "", note: "", amount: 1 },
    ]),
    ["Shopping", "Transport", "Subscriptions", null, null],
  );
  budget.saveCategory({ id: budget.category("Transport").id, name: "Transport", group: "needs", archived: true });
  assert.equal(categorizeByRules(budget, [{ payee: "Uber", note: "", amount: 1 }])[0], null);
});

test("import: preview uses Claude when connected, rules when not; commit adds rows", async () => {
  const { budget, call } = setup();
  const csv = "Date,Description,Amount\n2026-12-01,Big Bazaar,-450.00\n2026-12-02,Uber,-120\n2026-12-03,Salary,80000\nbad,row,x\n";
  mock.reply(jsonReply(JSON.stringify({ rows: [{ row: 0, category: "Groceries" }, { row: 1, category: "Transport" }] })));
  const viaClaude = (await (await call("POST", "/import/preview", { csv })).json()) as ImportPreview;
  assert.equal(viaClaude.categorizedBy, "claude");
  assert.equal(viaClaude.skipped, 1);
  assert.deepEqual(viaClaude.rows.map((r) => [r.type, r.category]), [["expense", "Groceries"], ["expense", "Transport"], ["income", null]]);

  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const viaRules = (await (await call("POST", "/import/preview", { csv })).json()) as ImportPreview;
    assert.equal(viaRules.categorizedBy, "rules");
    assert.deepEqual(viaRules.rows.map((r) => r.category), ["Groceries", "Transport", null]);
  } finally {
    process.env.ANTHROPIC_API_KEY = saved;
  }

  const commit = await call("POST", "/import/commit", { rows: viaClaude.rows });
  assert.deepEqual(await commit.json(), { added: 3 });
  assert.equal(budget.listTransactions({}).length, 3);
  assert.equal((await call("POST", "/import/commit", { rows: [{ ...viaClaude.rows[0], category: "Nope" }] })).status, 400);
  assert.equal((await call("POST", "/import/commit", { rows: [] })).status, 400);
  assert.equal((await call("POST", "/import/preview", { csv: "just,some,words\n1,2,3" })).status, 400);
});
