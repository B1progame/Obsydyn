import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Minimal D1Database on top of node:sqlite, so the real SQL and migrations run in tests without workerd. */
class Stmt {
  args: any[] = [];
  constructor(private db: DatabaseSync, public sql: string) {}
  bind(...a: any[]) { this.args = a; return this; }
  private prep() { return this.db.prepare(this.sql); }
  async first<T = any>(): Promise<T | null> { return ((this.prep().get(...this.args) as any) ?? null) as T | null; }
  async all<T = any>() { return { results: this.prep().all(...this.args) as T[], success: true, meta: {} }; }
  async run() {
    const r: any = this.prep().run(...this.args);
    return { success: true, meta: { changes: Number(r.changes) } };
  }
}

export function makeDb(): D1Database {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = join(import.meta.dirname, "..", "migrations");
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(join(dir, f), "utf8"));
  return {
    prepare: (sql: string) => new Stmt(db, sql),
    batch: async (stmts: Stmt[]) => {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) out.push(/^\s*SELECT/i.test(s.sql) ? await s.all() : await s.run());
        db.exec("COMMIT");
        return out;
      } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  } as unknown as D1Database;
}
