// Applies pending migrations to the Postgres at DATABASE_URL. Run with `npm run db:migrate`.
import pg from "pg";
import { connection, migrate } from "../lib/migrate.ts";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL. The embedded database migrates itself and does not need this command.");
  process.exit(1);
}

const client = new pg.Client(connection(url));
try {
  await client.connect();
  const done = await migrate({ exec: (sql) => client.query(sql), query: (sql, params) => client.query(sql, params) });
  console.log(done.length ? `Applied ${done.join(", ")}` : "Nothing to apply.");
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
