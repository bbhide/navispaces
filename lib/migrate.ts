import path from "node:path";
import { readdirSync, readFileSync } from "node:fs";

/*
 * Applies db/migrations/NNNN_name.sql in file-name order. Used by lib/db.ts for the embedded database and by
 * scripts/migrate.mjs for real Postgres. Node runs this file directly for the script, so it may import only
 * Node's own modules and may use only types that can be stripped (no enums, no parameter properties).
 */

/** One connection. `exec` runs a whole file; `query` runs one statement with parameters. */
export interface Executor {
  exec(sql: string): Promise<unknown>;
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

const DIR = path.join(process.cwd(), "db", "migrations");
const LOCK = 727_001; // any fixed number; stops two deploys migrating at once

export function migrationFiles(dir = DIR): string[] {
  // The notes stop the build from taking "any folder" to mean that the whole project belongs in the server's files.
  const files = readdirSync(/* turbopackIgnore: true */ dir).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
  if (!files.length) throw new Error(`No migrations found in ${dir}. Start the app from the project folder.`);
  return files;
}

/** Applies every file not yet recorded, each in its own transaction, and returns the names it applied. */
export async function migrate(db: Executor, dir = DIR): Promise<string[]> {
  const files = migrationFiles(dir);
  const done: string[] = [];
  await db.query("select pg_advisory_lock($1)", [LOCK]);
  try {
    await db.exec(
      "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    const { rows } = await db.query("select name from schema_migrations");
    const applied = new Set(rows.map((r) => (r as { name: string }).name));
    for (const name of files) {
      if (applied.has(name)) continue;
      await db.exec("begin");
      try {
        await db.exec(readFileSync(/* turbopackIgnore: true */ path.join(/* turbopackIgnore: true */ dir, name), "utf8"));
        await db.query("insert into schema_migrations (name) values ($1)", [name]);
        await db.exec("commit");
      } catch (e) {
        await db.exec("rollback");
        throw new Error(`Migration ${name} failed: ${e instanceof Error ? e.message : e}`, { cause: e });
      }
      done.push(name);
    }
  } finally {
    await db.query("select pg_advisory_unlock($1)", [LOCK]);
  }
  return done;
}

/** TLS with a checked certificate, unless the address itself sets `sslmode`, which then wins. */
export function connection(url: string) {
  return { connectionString: url, ssl: true, connectionTimeoutMillis: 10_000 };
}
