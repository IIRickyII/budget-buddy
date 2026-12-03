import type { Database, SqlJsStatic } from "sql.js";

/**
 * Refuses anything that is not a Budget Buddy database. That includes a file
 * carrying triggers or views: the app creates neither, and a trigger would run
 * on every later save.
 */
export function checkBackup(SQL: SqlJsStatic, bytes: Uint8Array): string | null {
  if (bytes.length < 100 || new TextDecoder().decode(bytes.subarray(0, 16)) !== "SQLite format 3\0") {
    return "That file is not a Budget Buddy backup (it is not a SQLite database).";
  }
  let db: Database | undefined;
  try {
    db = new SQL.Database(bytes);
    const one = (sql: string) => db!.exec(sql)[0]?.values[0]?.[0];
    if (one("PRAGMA quick_check") !== "ok") return "That backup file is damaged.";
    const version = Number(one("PRAGMA user_version") ?? 0);
    const tables = Number(one("SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name IN ('settings', 'categories', 'transactions')"));
    if (version < 1 || tables !== 3) return "That database is not a Budget Buddy backup.";
    if (Number(one("SELECT count(*) FROM sqlite_master WHERE type IN ('trigger', 'view')")) > 0) {
      return "That backup contains triggers or views, which Budget Buddy never creates, so it can't be restored.";
    }
    return null;
  } catch {
    return "That file is not a Budget Buddy backup, or it is damaged.";
  } finally {
    db?.close();
  }
}
