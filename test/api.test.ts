import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../src/server/app.ts";
import { Budget } from "../src/server/budget.ts";
import { openDb } from "../src/server/db.ts";
import { nodePlatform } from "../src/server/platform-node.ts";

const BASE = "http://127.0.0.1:4477/api";
const app = () => createApp(new Budget(openDb(":memory:"), () => new Date(2026, 11, 10, 12)), nodePlatform(4477));
const json = (method: string, body: unknown, headers: Record<string, string> = {}) => ({
  method,
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});
const tx = { amount: 12.5, payee: "Cafe", category: "Dining out", date: "2026-12-03" };

let a: ReturnType<typeof app>;
beforeEach(() => {
  a = app();
});

test("GET /api/state", async () => {
  const res = await a.request(`${BASE}/state`);
  assert.equal(res.status, 200);
  const s = await res.json();
  assert.equal(s.today, "2026-12-10");
  assert.equal(s.month, "2026-12");
  assert.equal(s.settings.currency, "USD");
});

test("tools: success, bad input, unknown tool", async () => {
  const ok = await a.request(`${BASE}/tools/add_transaction`, json("POST", tx));
  assert.equal(ok.status, 200);
  assert.ok((await ok.json()).result);

  const bad = await a.request(`${BASE}/tools/add_transaction`, json("POST", { amount: -1 }));
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /Invalid input/);

  const unknown = await a.request(`${BASE}/tools/nope`, json("POST", {}));
  assert.equal(unknown.status, 404);
});

test("guards: content type, origin, host", async () => {
  const noJson = await a.request(`${BASE}/tools/get_setup`, { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" });
  assert.equal(noJson.status, 415);
  const foreign = await a.request(`${BASE}/tools/get_setup`, json("POST", {}, { origin: "http://evil.example" }));
  assert.equal(foreign.status, 403);
  const sameOrigin = await a.request(`${BASE}/tools/get_setup`, json("POST", {}, { origin: "http://127.0.0.1:4477" }));
  assert.equal(sameOrigin.status, 200);
  const host = await a.request("http://evil.example:4477/api/state");
  assert.equal(host.status, 403);
});

test("changes version moves after a write; export includes the transaction", async () => {
  const before = (await (await a.request(`${BASE}/changes`)).json()).version;
  await a.request(`${BASE}/tools/add_transaction`, json("POST", tx));
  const after = (await (await a.request(`${BASE}/changes`)).json()).version;
  assert.notEqual(before, after);
  const exported = await (await a.request(`${BASE}/export`)).text();
  assert.match(exported, /Cafe/);
});

test("reset needs the ERASE confirmation", async () => {
  await a.request(`${BASE}/tools/add_transaction`, json("POST", tx));
  const refused = await a.request(`${BASE}/reset`, json("POST", {}));
  assert.equal(refused.status, 400);
  assert.match(await (await a.request(`${BASE}/export`)).text(), /Cafe/);
  const ok = await a.request(`${BASE}/reset`, json("POST", { confirm: "ERASE" }));
  assert.equal(ok.status, 200);
  assert.doesNotMatch(await (await a.request(`${BASE}/export`)).text(), /Cafe/);
});

test("settings reject a bad currency", async () => {
  const res = await a.request(`${BASE}/settings`, json("PUT", { currency: "dollars" }));
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /currency/);
});

// Claude Desktop integration, always against a temp config.
let dir: string;
let file: string;
const prevEnv = process.env.CLAUDE_DESKTOP_CONFIG;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "bb-api-"));
  file = path.join(dir, "claude_desktop_config.json");
  process.env.CLAUDE_DESKTOP_CONFIG = file;
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  if (prevEnv === undefined) delete process.env.CLAUDE_DESKTOP_CONFIG;
  else process.env.CLAUDE_DESKTOP_CONFIG = prevEnv;
});
const install = () => a.request(`${BASE}/integrations/claude-desktop`, json("POST", {}));

test("integrations: info reflects the config file", async () => {
  let info = await (await a.request(`${BASE}/integrations`)).json();
  assert.equal(info.desktop.configPath, file);
  assert.equal(info.desktop.appFound, true);
  assert.equal(info.desktop.installed, false);
  // The same node binary as this process, preferably by its stable PATH name (e.g. /opt/homebrew/bin/node).
  assert.equal(fs.realpathSync(info.mcp.command), fs.realpathSync(process.execPath));
  assert.match(info.mcp.args[0], /src\/mcp\/server\.ts$/);
  assert.ok(info.mcp.env.BUDGET_BUDDY_DB);
  assert.deepEqual(JSON.parse(info.desktop.snippet).mcpServers["budget-buddy"], info.mcp);
  assert.match(info.claudeCodeCommand, /^claude mcp add /);
  await install();
  info = await (await a.request(`${BASE}/integrations`)).json();
  assert.equal(info.desktop.installed, true);
});

test("integrations: install keeps other config, backs up, and is idempotent", async () => {
  const original = { theme: "dark", mcpServers: { other: { command: "x" } } };
  fs.writeFileSync(file, JSON.stringify(original));
  const res = await install();
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.equal(out.configPath, file);
  assert.equal(out.backupPath, `${file}.budget-buddy.bak`);
  assert.deepEqual(JSON.parse(fs.readFileSync(out.backupPath, "utf8")), original);
  const cfg = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(cfg.theme, "dark");
  assert.deepEqual(cfg.mcpServers.other, { command: "x" });
  assert.equal(fs.realpathSync(cfg.mcpServers["budget-buddy"].command), fs.realpathSync(process.execPath));
  const first = fs.readFileSync(file, "utf8");
  assert.equal((await install()).status, 200);
  assert.equal(fs.readFileSync(file, "utf8"), first);
});

test("integrations: install with no existing file has no backup", async () => {
  const out = await (await install()).json();
  assert.equal(out.backupPath, null);
  assert.ok(JSON.parse(fs.readFileSync(file, "utf8")).mcpServers["budget-buddy"]);
});

test("integrations: invalid JSON is refused and left untouched", async () => {
  fs.writeFileSync(file, "{ not json");
  const res = await install();
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /valid JSON/);
  assert.equal(fs.readFileSync(file, "utf8"), "{ not json");
  assert.equal(fs.existsSync(`${file}.budget-buddy.bak`), false);
});

test("integrations: a missing Claude Desktop folder is an error", async () => {
  process.env.CLAUDE_DESKTOP_CONFIG = path.join(dir, "nope", "claude_desktop_config.json");
  const res = await install();
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /isn't installed/);
  const info = await (await a.request(`${BASE}/integrations`)).json();
  assert.equal(info.desktop.appFound, false);
});
