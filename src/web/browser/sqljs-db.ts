import type { BindParams, Database } from "sql.js";
import type { SqlDatabase, SqlStatement, SqlValue } from "../../server/schema.ts";

/**
 * The slice of node:sqlite that the budget service uses, over sql.js (SQLite
 * compiled to WebAssembly), so the same code runs in the browser. Statements
 * are prepared per call because sql.js frees them all when the database is
 * exported for saving. `changed` runs after every write.
 */
export class SqlJsDatabase implements SqlDatabase {
  readonly raw: Database;
  readonly changed: () => void;

  constructor(raw: Database, changed: () => void) {
    this.raw = raw;
    this.changed = changed;
  }

  exec(sql: string): void {
    this.raw.exec(sql);
    this.changed();
  }

  prepare(sql: string): SqlStatement {
    const raw = this.raw;
    const rows = (params: SqlValue[], limit: number) => {
      const statement = raw.prepare(sql);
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
        raw.run(sql, params as BindParams);
        const changes = raw.getRowsModified();
        const id = raw.exec("SELECT last_insert_rowid()")[0]?.values[0]?.[0] ?? 0;
        this.changed();
        return { changes, lastInsertRowid: Number(id) };
      },
    };
  }
}
