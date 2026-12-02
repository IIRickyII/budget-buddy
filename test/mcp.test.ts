import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { TOOLS } from "../src/server/tools.ts";

const serverPath = path.resolve(import.meta.dirname, "../src/mcp/server.ts");
let dir: string;
let client: Client;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "bb-mcp-"));
  // The transport merges env onto a small safe subset of process.env (PATH, HOME, ...).
  const transport = new StdioClientTransport({ command: process.execPath, args: [serverPath], env: { BUDGET_BUDDY_DB: path.join(dir, "test.db") } });
  client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(transport);
});

after(async () => {
  await client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const textOf = (res: Awaited<ReturnType<Client["callTool"]>>) => (res.content as { type: string; text: string }[])[0].text;

test("lists exactly the registry's tools with matching hints", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), TOOLS.map((t) => t.name).sort());
  for (const t of TOOLS) {
    const listed = tools.find((x) => x.name === t.name)!;
    assert.equal(listed.annotations?.readOnlyHint, t.hints.readOnly, `${t.name} readOnlyHint`);
    assert.equal(listed.annotations?.destructiveHint, t.hints.destructive ?? false, `${t.name} destructiveHint`);
  }
});

test("get_setup returns the 16 starter categories", async () => {
  const res = await client.callTool({ name: "get_setup", arguments: {} });
  assert.notEqual(res.isError, true);
  assert.equal(JSON.parse(textOf(res)).categories.length, 16);
});

test("a transaction added over MCP shows up in the overview", async () => {
  const date = new Date().toISOString().slice(0, 7) + "-01";
  const add = await client.callTool({ name: "add_transaction", arguments: { amount: 42.5, payee: "Corner Market", category: "Groceries", date } });
  assert.notEqual(add.isError, true);
  const res = await client.callTool({ name: "get_budget_overview", arguments: { month: date.slice(0, 7) } });
  assert.match(textOf(res), /42\.5/);
});

test("bad input comes back as a readable error", async () => {
  const res = await client.callTool({ name: "get_budget_overview", arguments: { month: "Dec" } });
  assert.equal(res.isError, true);
  assert.match(textOf(res), /YYYY-MM/);
});

test("both prompts are listed and plan_my_month renders a message", async () => {
  const { prompts } = await client.listPrompts();
  assert.deepEqual(prompts.map((p) => p.name).sort(), ["monthly_review", "plan_my_month"]);
  const p = await client.getPrompt({ name: "plan_my_month", arguments: { month: "2027-01" } });
  assert.equal(p.messages[0].role, "user");
  assert.match((p.messages[0].content as { text: string }).text, /plan_month/);
});
