import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { defaults, Pool, types } from "pg";
import { building, requireDatabaseSetting } from "./embedded";
import { connection, migrate, migrationFiles } from "./migrate";

/**
 * Postgres. With DATABASE_URL set this is a real server through a small pool; without it, PGlite embedded in
 * this process, kept in DATA_DIR (default .data, or memory:// for one that vanishes). The SQL is the same.
 * Tables live in db/migrations, never here. In production the embedded one needs ALLOW_EMBEDDED_DB=1 (lib/embedded.ts).
 */
export type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

interface Client {
  q: Query;
  tx<T>(fn: (q: Query) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const g = globalThis as unknown as { __db?: Promise<Client> };

/**
 * What a failed query throws. The drivers' own errors carry the values: PGlite in `params`, Postgres in `detail`
 * ("Key (phone)=(...) already exists"), `where` and sometimes the message. Whoever logs one would log a phone number.
 */
export class QueryError extends Error {
  name = "QueryError";
  code?: string;
  constraint?: string;
  table?: string;
  /** Where in `sql` the fault is, counted from 1. */
  position?: string;
  sql?: string;
}

function withoutValues(e: unknown, sql?: string, params: unknown[] = []): unknown {
  // Anything the driver did not raise, such as an error thrown by the function given to tx(), goes through as it is.
  if (!(e instanceof Error) || e instanceof QueryError || !("severity" in e || "params" in e || "detail" in e)) return e;
  const from = e as Error & { code?: string; constraint?: string; table?: string; position?: string };
  let message = from.message;
  for (const p of params.flat()) {
    const text = String(p ?? "");
    if (text.length > 3) message = message.replaceAll(text, "[value]");
  }
  const { code, constraint, table, position } = from;
  return Object.assign(new QueryError(message), { code, constraint, table, position, sql });
}

const guarded = (run: Query): Query => async <T>(sql: string, params: unknown[] = []) => {
  try {
    return await run<T>(sql, params);
  } catch (e) {
    throw withoutValues(e, sql, params);
  }
};

const INT8_LIST = 1016;
const DATE_LIST = 1182;
const textList = types.getTypeParser(1009 as Parameters<typeof types.getTypeParser>[0], "text") as unknown as (v: string) => (string | null)[];
const utcDay = (v: string) => new Date(`${v}T00:00:00Z`);

// A Date sent as a parameter goes in UTC, not in the server machine's own zone, so its day cannot shift.
defaults.parseInputDatesAsUTC = true;

async function openPostgres(url: string): Promise<Client> {
  const pool = new Pool({
    ...connection(url),
    max: 5,
    // Read counts and dates as PGlite does, so code tested on one behaves the same on the other.
    types: {
      getTypeParser: ((oid: number, format?: "text" | "binary") => {
        if (oid === types.builtins.INT8) return Number;
        if (oid === types.builtins.DATE) return utcDay;
        if (oid === INT8_LIST) return (v: string) => textList(v).map((x) => (x === null ? null : Number(x)));
        if (oid === DATE_LIST) return (v: string) => textList(v).map((x) => (x === null ? null : utcDay(x)));
        return types.getTypeParser(oid, format as "text");
      }) as typeof types.getTypeParser,
    },
  });
  // Without a listener, the server dropping an idle connection would end the process.
  pool.on("error", (e) => console.error("Database connection lost:", e.message));
  try {
    const { rows: table } = await pool.query("select to_regclass('schema_migrations') is not null as found");
    const { rows } = table[0].found ? await pool.query("select name from schema_migrations") : { rows: [] };
    const applied = new Set(rows.map((r) => r.name));
    // Every file, not only the newest: a lower-numbered one can arrive later from another branch.
    const missing = migrationFiles().filter((f) => !applied.has(f));
    if (missing.length) throw new Error(`The database is missing ${missing.join(", ")}. Run: npm run db:migrate`);
  } catch (e) {
    await pool.end();
    throw e;
  }
  return {
    q: async <T>(text: string, params: unknown[] = []) => (await pool.query(text, params)).rows as T[],
    async tx(fn) {
      const c = await pool.connect();
      let broken: Error | undefined;
      try {
        await c.query("begin");
        const out = await fn(async <T>(text: string, params: unknown[] = []) => (await c.query(text, params)).rows as T[]);
        await c.query("commit");
        return out;
      } catch (e) {
        await c.query("rollback").catch((err: Error) => {
          broken = err;
        });
        throw e;
      } finally {
        c.release(broken); // a connection that could not roll back is thrown away, not reused
      }
    },
    close: () => pool.end(),
  };
}

async function openEmbedded(): Promise<Client> {
  requireDatabaseSetting();
  // A build must never open the on-disk database that a running app holds.
  const dir = building() ? "memory://" : (process.env.DATA_DIR || path.join(process.cwd(), ".data"));
  const memory = dir.startsWith("memory://");
  if (!memory) mkdirSync(dir, { recursive: true });
  const pg = memory ? new PGlite() : new PGlite(path.join(dir, "pg"));
  const run: Query = async <T>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows;
  await migrate(pg);
  if (process.env.NODE_ENV !== "production" && !process.env.VITEST) {
    const [{ n }] = await run<{ n: number }>("select count(*)::int as n from leads");
    if (n === 0) await seed(run);
  }
  return {
    q: run,
    tx: (fn) => pg.transaction((t) => fn(async <T>(text: string, params: unknown[] = []) => (await t.query<T>(text, params)).rows)),
    close: () => pg.close(),
  };
}

function client(): Promise<Client> {
  if (!g.__db) {
    // TEST_DB is a throwaway database made by tests/setup.ts. It has its own name so that everything which asks
    // "is this a real database?" by looking at DATABASE_URL behaves as it does on the embedded one.
    const url = process.env.DATABASE_URL || (process.env.VITEST ? process.env.TEST_DB : undefined);
    const opening = url ? openPostgres(url) : openEmbedded();
    g.__db = opening;
    // Forget a failed start, so the next request tries again once the cause is fixed.
    opening.catch(() => {
      if (g.__db === opening) g.__db = undefined;
    });
  }
  return g.__db;
}

/** Set while `tx` runs its function, so that a stray outer `q` is caught below. */
const inTx = new AsyncLocalStorage<{ open: boolean }>();

function refuseInsideTx() {
  if (inTx.getStore()?.open) {
    throw new Error("Inside tx(), use the q it passes in. The outer one is not part of the transaction and can hang.");
  }
}

export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  refuseInsideTx();
  return guarded((await client()).q)<T>(text, params);
}

/** Runs `fn` in one transaction: all of it is kept, or none of it if `fn` throws. Use only the `q` passed in. */
export async function tx<T>(fn: (q: Query) => Promise<T>): Promise<T> {
  refuseInsideTx();
  const c = await client();
  const state = { open: true };
  try {
    return await inTx.run(state, () => c.tx((run) => fn(guarded(run))));
  } catch (e) {
    throw withoutValues(e); // a constraint checked only at the commit
  } finally {
    state.open = false;
  }
}

/** Closes the database; the next query opens it again. For tests and scripts. */
export async function closeDb(): Promise<void> {
  const open = g.__db;
  g.__db = undefined;
  await (await open)?.close();
}

/** Sample leads so the sales desk is not empty in a demo. Numbers are invented and marked as samples.
 *  Runs by itself only on an empty local database, never in production; a test that wants it calls it. */
export async function seed(run: Query = q) {
  type Ev = [type: string, slug: string | null, hoursAgo: number, meta?: Record<string, unknown>];
  const leads: { phone: string; contact: boolean; alerts: boolean; enquiryHoursAgo: number | null; events: Ev[] }[] = [
    {
      phone: "9000000101",
      contact: true,
      alerts: true,
      enquiryHoursAgo: 20,
      events: [
        ["project_view", "karnala-heights-panvel", 52],
        ["long_view", "karnala-heights-panvel", 51.9],
        ["project_view", "sahyadri-greens-panvel", 51],
        ["compare", null, 50.8, { slugs: ["karnala-heights-panvel", "sahyadri-greens-panvel"] }],
        ["login", null, 50.5],
        ["cost_sheet", "karnala-heights-panvel", 50.4],
        ["project_view", "karnala-heights-panvel", 20.2],
        ["callback", "karnala-heights-panvel", 20, { channel: "call" }],
      ],
    },
    {
      phone: "9000000102",
      contact: true,
      alerts: false,
      enquiryHoursAgo: 150,
      events: [
        ["project_view", "runway-vista-ulwe", 152],
        ["investor_view", "runway-vista-ulwe", 151.8],
        ["login", null, 150],
        ["cost_sheet", "runway-vista-ulwe", 149.9],
        ["project_view", "setu-skyline-ulwe", 149],
        ["long_view", "setu-skyline-ulwe", 148.9],
      ],
    },
    {
      phone: "9000000103",
      contact: false,
      alerts: true,
      enquiryHoursAgo: null,
      events: [
        ["project_view", "hillcrest-kharghar", 30],
        ["project_view", "golf-meadow-kharghar", 29.8],
        ["compare", null, 29.5, { slugs: ["hillcrest-kharghar", "golf-meadow-kharghar"] }],
        ["login", null, 29.3],
      ],
    },
    {
      phone: "9000000104",
      contact: true,
      alerts: true,
      enquiryHoursAgo: 5,
      events: [
        ["project_view", "parkline-residences-kharghar", 6],
        ["long_view", "parkline-residences-kharghar", 5.9],
        ["login", null, 5.2],
        ["cost_sheet", "parkline-residences-kharghar", 5.1],
        ["callback", "parkline-residences-kharghar", 5, { channel: "whatsapp" }],
      ],
    },
    {
      phone: "9000000105",
      contact: false,
      alerts: false,
      enquiryHoursAgo: null,
      events: [
        ["project_view", "harbour-crest-ulwe", 75],
        ["login", null, 74.8],
      ],
    },
  ];
  for (let i = 0; i < leads.length; i++) {
    const l = leads[i];
    const id = `sample-${i + 1}`;
    const vid = `sample-visitor-${i + 1}`;
    const first = Math.max(...l.events.map((e) => e[2]));
    await run(
      `insert into leads (id, phone, created_at, consent_contact, consent_contact_at, consent_alerts, consent_alerts_at, last_enquiry_at, is_sample)
       values ($1, $2, now() - make_interval(secs => $3), $4, case when $4 then now() - make_interval(secs => $3) end,
               $5, case when $5 then now() - make_interval(secs => $3) end,
               case when $6::float8 is null then null else now() - make_interval(secs => $6::float8) end, true)`,
      [id, l.phone, first * 3600, l.contact, l.alerts, l.enquiryHoursAgo === null ? null : l.enquiryHoursAgo * 3600],
    );
    await run("insert into visitors (id, lead_id) values ($1, $2)", [vid, id]);
    for (const [type, slug, hoursAgo, meta] of l.events) {
      await run(
        "insert into events (visitor_id, type, slug, meta, created_at) values ($1, $2, $3, $4, now() - make_interval(secs => $5))",
        [vid, type, slug, meta ? JSON.stringify(meta) : null, hoursAgo * 3600],
      );
    }
  }
}
