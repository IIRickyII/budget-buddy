import type { SqlJsStatic } from "sql.js";

/** Refuses anything that is not a Budget Buddy database. */
export function checkBackup(SQL: SqlJsStatic, bytes: Uint8Array): string | null {
  if (bytes.length < 100 || new TextDecoder().decode(bytes.subarray(0, 16)) !== "SQLite format 3\0") {
    return "That file is not a Budget Buddy backup (it is not a SQLite database).";
  }
  const db = new SQL.Database(bytes);
  try {
    const version = Number(db.exec("PRAGMA user_version")[0]?.values[0]?.[0] ?? 0);
    const tables = db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('settings', 'categories', 'transactions')")[0]?.values.length ?? 0;
    return version >= 1 && tables === 3 ? null : "That database is not a Budget Buddy backup.";
  } finally {
    db.close();
  }
}
