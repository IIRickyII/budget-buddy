import type { BindParams, Database } from "sql.js";
import type { SqlDatabase, SqlStatement, SqlValue } from "../../server/schema.ts";

/**
 * The slice of node:sqlite that the budget service uses, over sql.js (SQLite
 * compiled to WebAssembly), so the same code runs in the browser. Statements
 * are prepared per call and look up `raw` each time, because sql.js frees them
 * all when the database is exported, and because `replace` can swap in a newer
 * copy of the file (from another device) under a running app. `changed` runs
 * after every write.
 */
export class SqlJsDatabase implements SqlDatabase {
  raw: Database;
  readonly changed: () => void;

  constructor(raw: Database, changed: () => void) {
    this.raw = raw;
    this.changed = changed;
  }

  /** Swap in another database file; the old one is closed. */
  replace(raw: Database): void {
    const old = this.raw;
    this.raw = raw;
    old.close();
  }

  exec(sql: string): void {
    this.raw.exec(sql);
    this.changed();
  }

  prepare(sql: string): SqlStatement {
    const rows = (params: SqlValue[], limit: number) => {
      const statement = this.raw.prepare(sql);
      try {
        statement.bind(params as BindParams);
        const out: Record<string, unknown>[] = [];
        while (out.length < limit && statement.step()) out.push(statement.getAsObject());
        return out;
      } finally {
        statement.free();
      }
    };
    return {
      get: (...params) => rows(params, 1)[0],
      all: (...params) => rows(params, Infinity),
      run: (...params) => {
        this.raw.run(sql, params as BindParams);
        const changes = this.raw.getRowsModified();
        const id = this.raw.exec("SELECT last_insert_rowid()")[0]?.values[0]?.[0] ?? 0;
        this.changed();
        return { changes, lastInsertRowid: Number(id) };
      },
    };
  }
}
