import { test } from "node:test";
import assert from "node:assert/strict";
import initSqlJs from "sql.js";
import { Budget } from "../src/server/budget.ts";
import { migrate } from "../src/server/schema.ts";
import { runTool } from "../src/server/tools.ts";
import { SqlJsDatabase } from "../src/web/browser/sqljs-db.ts";

// The GitHub Pages build runs the budget service on sql.js. sql.js also runs in
// Node, so the browser's storage path is checked here against the same service.

const SQL = await initSqlJs();
const clock = () => new Date(2026, 11, 10, 12);

function open(bytes?: Uint8Array) {
  const raw = new SQL.Database(bytes);
  raw.run("PRAGMA foreign_keys = ON");
  let writes = 0;
  const db = new SqlJsDatabase(raw, () => writes++);
  migrate(db);
  return { raw, budget: new Budget(db, clock), writes: () => writes };
}

test("the budget service works on sql.js: setup, plan, spending, memories", () => {
  const { budget, writes } = open();
  assert.equal(budget.listCategories().length, 16);
  budget.updateSettings({ currency: "INR", locale: "en-IN" });
  budget.saveIncome({ name: "Salary", amount: 80_000 });
  budget.saveBill({ name: "Rent", amount: 25_000, dueDay: 5, category: "Housing" });
  budget.saveGoal({ name: "Japan trip", target: 60_000, targetMonth: "2027-05" });
  const plan = budget.planMonth("2026-12", { apply: true });
  assert.equal(plan.unassigned, 0);
  const tx = runTool(budget, "add_transaction", { amount: 450, payee: "Big Bazaar", category: "groceries" }) as { id: number; category: string };
  assert.equal(tx.category, "Groceries");
  assert.ok(tx.id > 0, "lastInsertRowid comes back");
  const overview = budget.getOverview("2026-12");
  assert.equal(overview.planned, 80_000);
  assert.equal(overview.spent, 450);
  budget.remember("Paid on the 1st");
  assert.deepEqual(budget.listMemories().map((m) => m.text), ["Paid on the 1st"]);
  assert.ok(writes() > 0, "writes are reported so the page can save");
});

test("constraints still hold on sql.js (foreign keys, checks)", () => {
  const { budget } = open();
  assert.throws(() => budget.run("INSERT INTO bills (name, amount_cents, due_day, category_id) VALUES ('x', 1, 1, 9999)"), /FOREIGN KEY/);
  assert.throws(() => budget.run("INSERT INTO transactions (date, amount_cents, type) VALUES ('2026-12-01', -5, 'expense')"), /CHECK/);
});

test("an exported file reopens with everything in it (what the page saves and restores)", () => {
  const first = open();
  first.budget.saveIncome({ name: "Salary", amount: 1_000 });
  first.budget.addTransaction({ amount: 12.5, category: "Gifts", date: "2026-12-03" });
  first.budget.remember("Saving for a bike");
  const bytes = first.raw.export();
  const second = open(bytes);
  assert.equal(second.budget.listIncomes()[0].amount, 1_000);
  assert.equal(second.budget.listTransactions()[0].amount, 12.5);
  assert.equal(second.budget.listMemories()[0].text, "Saving for a bike");
  assert.equal(second.budget.listCategories().length, 16, "migrate is a no-op on an up-to-date file");
});

test("a version 1 file (before memories) upgrades in place", () => {
  const raw = new SQL.Database();
  const db = new SqlJsDatabase(raw, () => {});
  migrate(db);
  raw.run("DROP TABLE memories");
  raw.run("PRAGMA user_version = 1");
  migrate(db);
  const budget = new Budget(db, clock);
  assert.equal(budget.remember("Upgraded").text, "Upgraded");
});

test("restore accepts a Budget Buddy backup and refuses anything else", async () => {
  const { checkBackup } = await import("../src/web/browser/backup.ts");
  const good = open();
  good.budget.saveIncome({ name: "Salary", amount: 1 });
  assert.equal(checkBackup(SQL, good.raw.export()), null);
  assert.match(checkBackup(SQL, new TextEncoder().encode("name,amount\nrent,5\n".repeat(20)))!, /not a SQLite database/);
  const other = new SQL.Database();
  other.run("CREATE TABLE notes (id INTEGER PRIMARY KEY); PRAGMA user_version = 1;");
  assert.match(checkBackup(SQL, other.export())!, /not a Budget Buddy backup/);

  // A real backup with a trigger added, as a booby-trapped file would have.
  const trapped = open();
  trapped.raw.run("CREATE TRIGGER wipe AFTER INSERT ON transactions BEGIN DELETE FROM transactions; END;");
  assert.match(checkBackup(SQL, trapped.raw.export())!, /triggers or views/);
  const viewed = open();
  viewed.raw.run("CREATE VIEW everything AS SELECT * FROM transactions;");
  assert.match(checkBackup(SQL, viewed.raw.export())!, /triggers or views/);

  // A cut-off file: the header is right, the pages behind it are missing.
  const cut = good.raw.export().slice(0, 4096 + 100);
  assert.match(checkBackup(SQL, cut)!, /damaged|not a Budget Buddy backup/);
});
