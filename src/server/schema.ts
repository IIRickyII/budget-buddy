// The schema and migrations, for any SQLite that fits SqlDatabase: Node's
// node:sqlite on this computer (db.ts) and sql.js in the browser
// (src/web/browser/). Money columns are integer cents.

export type SqlValue = null | number | bigint | string | Uint8Array;

export interface SqlStatement {
  get(...params: SqlValue[]): unknown;
  all(...params: SqlValue[]): unknown[];
  run(...params: SqlValue[]): { changes: number | bigint; lastInsertRowid: number | bigint };
}

/** The slice of node:sqlite's DatabaseSync that Budget Buddy uses. */
export interface SqlDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqlStatement;
}

const SCHEMA_V1 = `
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE categories (
  id       INTEGER PRIMARY KEY,
  name     TEXT NOT NULL UNIQUE COLLATE NOCASE,
  grp      TEXT NOT NULL CHECK (grp IN ('needs', 'wants', 'savings', 'debt')),
  archived INTEGER NOT NULL DEFAULT 0,
  sort     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE income_sources (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  active       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE bills (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  due_day      INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
  category_id  INTEGER NOT NULL REFERENCES categories (id),
  active       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE goals (
  id             INTEGER PRIMARY KEY,
  name           TEXT NOT NULL,
  target_cents   INTEGER NOT NULL CHECK (target_cents > 0),
  starting_cents INTEGER NOT NULL DEFAULT 0 CHECK (starting_cents >= 0),
  target_month   TEXT,
  category_id    INTEGER NOT NULL UNIQUE REFERENCES categories (id),
  active         INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE months (
  month        TEXT PRIMARY KEY,
  income_cents INTEGER,
  plan_source  TEXT,
  plan_note    TEXT,
  updated_at   TEXT
);

CREATE TABLE allocations (
  month         TEXT NOT NULL,
  category_id   INTEGER NOT NULL REFERENCES categories (id),
  planned_cents INTEGER NOT NULL CHECK (planned_cents >= 0),
  PRIMARY KEY (month, category_id)
);

CREATE TABLE transactions (
  id           INTEGER PRIMARY KEY,
  date         TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  type         TEXT NOT NULL CHECK (type IN ('expense', 'income')),
  payee        TEXT NOT NULL DEFAULT '',
  category_id  INTEGER REFERENCES categories (id),
  note         TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX transactions_date ON transactions (date);
CREATE INDEX transactions_category ON transactions (category_id, date);

CREATE TABLE conversations (
  id         INTEGER PRIMARY KEY,
  messages   TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

// v2: what the user asked Buddy to remember across chats.
const SCHEMA_V2 = `
CREATE TABLE memories (
  id         INTEGER PRIMARY KEY,
  text       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

/** Starter categories, in display order. Users rename, add and archive freely. */
export const DEFAULT_CATEGORIES: [name: string, group: "needs" | "wants" | "savings" | "debt"][] = [
  ["Housing", "needs"],
  ["Groceries", "needs"],
  ["Utilities", "needs"],
  ["Transport", "needs"],
  ["Phone & internet", "needs"],
  ["Insurance", "needs"],
  ["Health", "needs"],
  ["Dining out", "wants"],
  ["Shopping", "wants"],
  ["Entertainment", "wants"],
  ["Subscriptions", "wants"],
  ["Personal care", "wants"],
  ["Travel", "wants"],
  ["Gifts", "wants"],
  ["Emergency fund", "savings"],
  ["Loan & card payments", "debt"],
];

export function migrate(db: SqlDatabase): void {
  // IMMEDIATE takes the write lock first, so a web server and an MCP server
  // starting together on a fresh file cannot both create the schema.
  db.exec("BEGIN IMMEDIATE");
  try {
    const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
    if (user_version < 1) {
      db.exec(SCHEMA_V1);
      const insert = db.prepare("INSERT INTO categories (name, grp, sort) VALUES (?, ?, ?)");
      DEFAULT_CATEGORIES.forEach(([name, group], i) => insert.run(name, group, i + 1));
      db.exec("PRAGMA user_version = 1");
    }
    if (user_version < 2) {
      db.exec(SCHEMA_V2);
      db.exec("PRAGMA user_version = 2");
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Run fn inside a transaction; roll back if it throws. */
export function inTransaction<T>(db: SqlDatabase, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
