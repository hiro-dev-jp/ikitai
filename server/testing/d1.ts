import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

type Param = string | number | null;

/** テスト用: Node 内蔵の SQLite で D1 の使う分（prepare/bind/first/all/run/batch）だけを再現する */
export function createTestD1(): D1Database {
  const db = new DatabaseSync(':memory:');
  // テストはリポジトリのルートで実行する（npm test）
  for (const f of readdirSync('migrations').filter((n) => n.endsWith('.sql')).sort()) {
    db.exec(readFileSync(`migrations/${f}`, 'utf8'));
  }

  class Stmt {
    constructor(
      readonly sql: string,
      readonly params: Param[] = [],
    ) {}
    bind(...params: Param[]) {
      return new Stmt(this.sql, params);
    }
    async first<T>() {
      return ((db.prepare(this.sql).get(...this.params) as T | undefined) ?? null) as T | null;
    }
    async all<T>() {
      return { results: db.prepare(this.sql).all(...this.params) as T[], success: true, meta: {} };
    }
    async run() {
      const r = db.prepare(this.sql).run(...this.params);
      return { results: [], success: true, meta: { changes: Number(r.changes) } };
    }
  }

  const d1 = {
    prepare: (sql: string) => new Stmt(sql),
    // D1 の batch と同じく、まとめて成功かまとめて失敗
    async batch(stmts: Stmt[]) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return d1 as unknown as D1Database;
}
