import { createHash } from "node:crypto";
import { removeSample } from "../scripts/load-sample-data.mjs";

/*
 * Copies the built-in database (PGlite) into an empty, migrated Postgres. Used by scripts/copy-to-postgres.mjs, whose
 * header has the rules in words. Tables, keys and foreign keys come from the database's own catalogue, so a table
 * added by a later migration is copied without a change here. Node runs this file directly: only types that can be
 * stripped, and no "@/" imports.
 */

type Row = (string | null)[];

/** One connection. `rows` gives each row as an array of texts; `q` gives objects, as in lib/db.ts. */
export interface Side {
  rows(sql: string, params?: unknown[]): Promise<Row[]>;
  q<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

/** A reason to stop that is safe to print. Any other error may carry a row's values. */
export class Refused extends Error {
  name = "Refused";
}

export interface TableReport {
  table: string;
  source: number;
  /** Sample rows, and rows that belong to them, left behind. */
  sample: number;
  target: number;
  /** Rows already in the target, which are kept as they are there. */
  skipped: number;
  /** Of those, how many are not the same as the source's. */
  differ: number;
  copy: number;
  sum?: { source: string; target: string; rows: number };
}

interface Column { name: string; type: string; sequence: string | null }
interface Table { name: string; columns: Column[]; primary: string[]; unique: string[][] }
interface ForeignKey { table: string; columns: string[]; to: string; toColumns: string[] }

// The number that lib/migrate.ts locks, so that a migration cannot run in the middle of a copy either.
const LOCK = 727_001;
/** What may be in the target first: `npm run db:migrate` and `db:reference` load areas and places, the import loads projects. */
const LOADED_FIRST = ["nodes", "places", "projects"];
/** Made to match data/places.json exactly by every `db:reference`, and its rows have no name of their own to match by. */
const TARGET_WINS = ["places"];
const MIGRATIONS = "schema_migrations";
const BATCH = 500;

const id = (name: string) => `"${name.replaceAll('"', '""')}"`;
const list = (names: string[]) => names.map(id).join(", ");
const texts = (names: string[]) => names.map((n) => `${id(n)}::text`).join(", ");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Values travel as text. These make the text exact and the same from both, whatever each server is set to. */
async function plainText(db: Side, set: "set" | "set local") {
  for (const s of ["timezone = 'UTC'", "datestyle = 'ISO, YMD'", "intervalstyle = 'postgres'", "extra_float_digits = 1", "bytea_output = 'hex'"]) {
    await db.rows(`${set} ${s}`);
  }
}

async function readTables(db: Side): Promise<Table[]> {
  const tables = new Map<string, Table>();
  for (const [table, name, type, sequence] of await db.rows(
    `select c.relname::text, a.attname::text, format_type(a.atttypid, a.atttypmod),
            pg_get_serial_sequence(format('public.%I', c.relname), a.attname)
     from pg_class c join pg_attribute a on a.attrelid = c.oid
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition and c.relname <> $1
       and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
     order by c.relname::text collate "C", a.attnum`,
    [MIGRATIONS],
  )) {
    const t = tables.get(table!) ?? { name: table!, columns: [], primary: [], unique: [] };
    t.columns.push({ name: name!, type: type!, sequence });
    tables.set(table!, t);
  }
  for (const [table, primary, columns] of await db.rows(
    `select c.relname::text, i.indisprimary::text,
            (select json_agg(a.attname order by k.n)::text from unnest(i.indkey::int2[]) with ordinality k(att, n)
             join pg_attribute a on a.attrelid = c.oid and a.attnum = k.att)
     from pg_index i join pg_class c on c.oid = i.indrelid
     where c.relnamespace = 'public'::regnamespace and i.indisunique and i.indpred is null and i.indexprs is null`,
  )) {
    const t = tables.get(table!);
    if (!t) continue;
    if (primary === "true") t.primary = JSON.parse(columns!);
    else t.unique.push(JSON.parse(columns!));
  }
  return [...tables.values()];
}

async function readForeignKeys(db: Side): Promise<ForeignKey[]> {
  const names = (rel: string, keys: string) =>
    `(select json_agg(a.attname order by k.n)::text from unnest(f.${keys}) with ordinality k(att, n)
      join pg_attribute a on a.attrelid = f.${rel} and a.attnum = k.att)`;
  const rows = await db.rows(
    `select c.relname::text, ${names("conrelid", "conkey")}, r.relname::text, ${names("confrelid", "confkey")}
     from pg_constraint f join pg_class c on c.oid = f.conrelid join pg_class r on r.oid = f.confrelid
     where f.contype = 'f' and f.connamespace = 'public'::regnamespace order by f.conname`,
  );
  return rows.map(([table, columns, to, toColumns]) => ({
    table: table!, columns: JSON.parse(columns!), to: to!, toColumns: JSON.parse(toColumns!),
  }));
}

/** Tables a row points at come before the row's own table. */
function inOrder(tables: Table[], keys: ForeignKey[]): Table[] {
  const out: Table[] = [];
  let left = tables;
  while (left.length) {
    const ready = left.filter((t) => !keys.some((k) => k.table === t.name && left.some((o) => o.name === k.to)));
    if (!ready.length) throw new Refused(`These tables refer to each other in a circle, which this command cannot copy: ${left.map((t) => t.name).join(", ")}.`);
    out.push(...ready);
    left = left.filter((t) => !ready.includes(t));
  }
  return out;
}

/** LOADED_FIRST, and tables that point only at those, such as a project's phases. Never one that points at a person. */
function mayHaveRows(ordered: Table[], keys: ForeignKey[]): Set<string> {
  const ok = new Set<string>();
  for (const t of ordered) {
    const to = keys.filter((k) => k.table === t.name).map((k) => k.to);
    if (LOADED_FIRST.includes(t.name) || (to.length && to.every((n) => ok.has(n)))) ok.add(t.name);
  }
  return ok;
}

const count = async (db: Side, table: string) => Number((await db.rows(`select count(*)::text from public.${id(table)}`))[0][0]);
const readAll = (db: Side, t: Table) => db.rows(`select ${texts(t.columns.map((c) => c.name))} from public.${id(t.name)}`);

/** The same whatever order the rows come in; a repeated row counts each time. */
function checksum(rows: Row[]): string {
  const each = rows.map((r) => createHash("sha256").update(JSON.stringify(r)).digest("hex")).sort();
  return createHash("sha256").update(each.join()).digest("hex").slice(0, 16);
}

/** Picks columns out of a row, as one text to compare by. Null when any is null: such a key matches nothing. */
function picker(t: Table, names: string[]) {
  const at = names.map((n) => t.columns.findIndex((c) => c.name === n));
  return (r: Row) => (at.some((i) => r[i] === null) ? null : JSON.stringify(at.map((i) => r[i])));
}

/** A table that can hold only one row, its key being a true/false. The migration makes the row; the source's is the real one. */
const oneRow = (t: Table) => t.primary.length === 1 && t.columns.find((c) => c.name === t.primary[0])?.type === "boolean";

/** Which of the source's rows to write, where the target may have some of them. */
function sortOut(t: Table, source: Row[], target: Row[], report: TableReport, problems: string[]): Row[] {
  if (TARGET_WINS.includes(t.name) && target.length) {
    report.skipped = source.length;
    return [];
  }
  const key = picker(t, t.primary);
  const uniques = t.unique.map((u) => picker(t, u));
  const byKey = new Map(target.map((r) => [key(r), r]));
  const taken = uniques.map((u) => new Set(target.map(u)));
  // A number handed out by a sequence says nothing about what the row is: number 5 may be another project there.
  const numbered = t.primary.some((n) => t.columns.find((c) => c.name === n)?.sequence);
  const facts = (r: Row) => r.filter((_, i) => t.columns[i].name !== "created_at");
  let clash = 0;
  const out = source.filter((r) => {
    const there = byKey.get(key(r));
    if (!there) {
      if (uniques.some((u, i) => u(r) !== null && taken[i].has(u(r)))) clash++;
      return true;
    }
    const differs = !same(facts(r), facts(there));
    const named = uniques.some((u) => u(r) !== null);
    if (numbered && (named ? uniques.some((u) => u(r) !== u(there)) : differs)) clash++;
    report.skipped++;
    if (differs) report.differ++;
    return false;
  });
  if (clash) {
    problems.push(`${t.name}: ${clash} rows have the number or the name of a different row already in Postgres. Copy before importing or loading projects, into a database that has had only db:migrate and db:reference.`);
  }
  return out;
}

export interface CopyOptions {
  /** A scratch copy of the built-in database: sample rows are deleted from it. Never the real folder. */
  source: Side;
  /** One connection, not in a transaction. */
  target: Side;
  includeSample?: boolean;
  /** False: only look. */
  write?: boolean;
  /** Told what would be copied, before anything is written. */
  planned?: (report: TableReport[]) => void;
  /** Runs last, before the commit. Throw to keep nothing. */
  beforeCommit?: () => void;
}

/** Everything in one transaction on the target. Throws, with nothing kept, unless every table reads back the same. */
export async function copyDatabase(options: CopyOptions): Promise<TableReport[]> {
  const { target, write = false } = options;
  await plainText(options.source, "set");
  await target.rows(write ? "begin" : "begin read only");
  try {
    await plainText(target, "set local"); // inside, for a pooler that gives each transaction another connection
    const report = await run(options);
    await target.rows(write ? "commit" : "rollback");
    return report;
  } catch (e) {
    await target.rows("rollback").catch(() => {});
    throw e;
  }
}

async function run({ source, target, includeSample = false, write = false, planned, beforeCommit }: CopyOptions): Promise<TableReport[]> {
  if ((await target.rows("select pg_try_advisory_xact_lock($1)::text", [LOCK]))[0][0] !== "true") {
    throw new Refused("Another copy or a migration is running on this Postgres. Wait for it to end.");
  }

  const applied = async (db: Side) =>
    (await db.rows("select to_regclass('public.schema_migrations')::text"))[0][0] === null
      ? []
      : (await db.rows(`select name from public.${MIGRATIONS}`)).map((r) => r[0]!).sort();
  const [from, to] = [await applied(source), await applied(target)];
  const behind = from.filter((n) => !to.includes(n));
  const ahead = to.filter((n) => !from.includes(n));
  if (behind.length) throw new Refused(`Postgres is missing ${behind.join(", ")}. Run: npm run db:migrate`);
  if (ahead.length) throw new Refused(`The built-in database is missing ${ahead.join(", ")}. Start the site once on this release, so that it updates itself, stop it and try again.`);
  if (!from.length) throw new Refused("Neither database has any tables. Check the folder and DATABASE_URL.");

  const tables = await readTables(target);
  const shape = (all: Table[]) => all.flatMap((t) => t.columns.map((c) => `${t.name}.${c.name} ${c.type}`)).sort();
  const [mine, theirs] = [shape(await readTables(source)), shape(tables)];
  if (!same(mine, theirs)) {
    const odd = [...mine.filter((c) => !theirs.includes(c)), ...theirs.filter((c) => !mine.includes(c))];
    throw new Refused(`The migrations are the same but the tables are not: ${odd.join(", ")}.`);
  }
  const keys = await readForeignKeys(target);
  const ordered = inOrder(tables, keys);
  const loadedFirst = mayHaveRows(ordered, keys);

  if (write) {
    // Nobody else may write between the checks and the commit.
    await target.rows("set local lock_timeout = '10s'");
    await target.rows(`lock table ${ordered.map((t) => `public.${id(t.name)}`).join(", ")} in share row exclusive mode`);
  }

  // Read before the sample goes: a number it used is not given out again.
  const reached = new Map<string, number>();
  for (const t of ordered) {
    for (const c of t.columns) {
      if (!c.sequence) continue;
      const read = `select (last_value - case when is_called then 0 else 1 end)::text from ${c.sequence}`;
      reached.set(c.sequence, Math.max(Number((await source.rows(read))[0][0]), Number((await target.rows(read))[0][0])));
    }
  }

  const before = new Map<string, number>();
  for (const t of ordered) before.set(t.name, await count(source, t.name));
  if (!includeSample) {
    await removeSample(source.q);
    // And whatever a later migration marks the same way.
    for (const t of ordered) {
      const flag = t.columns.find((c) => c.type === "boolean" && (c.name === "sample" || c.name === "is_sample"));
      if (flag) await source.rows(`delete from public.${id(t.name)} where ${id(flag.name)}`);
    }
  }

  const problems: string[] = [];
  const report: TableReport[] = [];
  const chosen = new Map<string, Row[]>();
  for (const t of ordered) {
    const rows = await readAll(source, t);
    const r: TableReport = {
      table: t.name, source: before.get(t.name)!, sample: before.get(t.name)! - rows.length,
      target: await count(target, t.name), skipped: 0, differ: 0, copy: 0,
    };
    report.push(r);
    let copy = rows;
    if (r.target && rows.length && !oneRow(t)) {
      if (loadedFirst.has(t.name) && t.primary.length) copy = sortOut(t, rows, await readAll(target, t), r, problems);
      else problems.push(`${t.name}: Postgres already has ${r.target} rows. This command only fills an empty table.`);
    }
    r.copy = copy.length;
    chosen.set(t.name, copy);
  }

  for (const k of keys) {
    const rows = chosen.get(k.table)!;
    if (!rows.length) continue;
    const named = (name: string) => ordered.find((t) => t.name === name)!;
    const there = new Set([
      ...chosen.get(k.to)!.map(picker(named(k.to), k.toColumns)),
      ...(await target.rows(`select ${texts(k.toColumns)} from public.${id(k.to)}`)).map((r) => JSON.stringify(r)),
    ]);
    const pick = picker(named(k.table), k.columns);
    const lost = rows.map(pick).filter((v) => v !== null && !there.has(v)).length;
    if (lost) problems.push(`${k.table}: ${lost} rows point (${k.columns.join(", ")}) at rows of ${k.to} that would not be in Postgres.`);
  }

  planned?.(report);
  if (problems.length) throw new Refused(["Nothing was written.", ...problems].join("\n  "));
  if (!write) return report;

  // The triggers note who changed a row and when. The rows bring those facts with them, so the triggers must not run.
  const triggers = await target.rows(
    `select c.relname::text, t.tgname::text from pg_trigger t join pg_class c on c.oid = t.tgrelid
     where c.relnamespace = 'public'::regnamespace and not t.tgisinternal and t.tgenabled = 'O'`,
  );
  for (const [table, name] of triggers) await target.rows(`alter table public.${id(table!)} disable trigger ${id(name!)}`);

  for (const t of ordered) {
    const rows = chosen.get(t.name)!;
    if (oneRow(t) && rows.length) await target.rows(`delete from public.${id(t.name)}`);
    const names = t.columns.map((c) => c.name);
    const insert = `insert into public.${id(t.name)} (${list(names)}) overriding system value
      select ${t.columns.map((c, i) => `x.c${i}::${c.type}`).join(", ")}
      from unnest(${names.map((_, i) => `$${i + 1}::text[]`).join(", ")}) as x(${names.map((_, i) => `c${i}`).join(", ")})`;
    for (let i = 0; i < rows.length; i += BATCH) {
      const some = rows.slice(i, i + BATCH);
      await target.rows(insert, names.map((_, c) => some.map((r) => r[c])));
    }
  }

  for (const [table, name] of triggers) await target.rows(`alter table public.${id(table!)} enable trigger ${id(name!)}`);
  for (const t of ordered) {
    t.columns.forEach((c, i) => {
      if (c.sequence) reached.set(c.sequence, chosen.get(t.name)!.reduce((n, r) => Math.max(n, Number(r[i])), reached.get(c.sequence)!));
    });
  }
  // Not setval(), which a rollback does not undo.
  for (const [sequence, n] of reached) await target.rows(`alter sequence ${sequence} restart with ${n + 1}`);

  for (const t of ordered) {
    const r = report.find((x) => x.table === t.name)!;
    const rows = chosen.get(t.name)!;
    let back = await readAll(target, t);
    // Beside rows that were there already, only the copied ones are compared.
    if (r.target && !oneRow(t)) {
      const key = picker(t, t.primary);
      const copied = new Set(rows.map(key));
      back = t.primary.length ? back.filter((x) => copied.has(key(x))) : rows.length ? back : [];
    }
    r.sum = { source: checksum(rows), target: checksum(back), rows: back.length };
  }
  const bad = report.filter((r) => r.sum!.source !== r.sum!.target || r.sum!.rows !== r.copy);
  if (bad.length) throw new Refused(`Nothing was kept. These tables did not read back as they were sent: ${bad.map((r) => r.table).join(", ")}.`);
  beforeCommit?.();
  return report;
}
