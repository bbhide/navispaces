// Copies the built-in database (PGlite) into the Postgres at DATABASE_URL, once, at go-live. `npm run db:copy`.
//
//   npm run db:copy -- --from /var/lib/navispaces          looks, and says what it would copy. Writes nothing
//   npm run db:copy -- --from /var/lib/navispaces --yes    copies
//
// STOP THE SITE FIRST, and leave it stopped until it runs on Postgres: what is written meanwhile is not copied.
// --from is the data folder, the one with "pg" in it; without it, DATA_DIR. Run `npm run db:migrate` on Postgres first.
//
// Rules:
// - The folder is only read. The work is done on a private copy in the temporary folder, deleted at the end.
// - Invented projects, leads and locality rates stay behind, with everything that belongs to them (as `db:sample --remove`
//   does). A real person's save of an invented project goes too. --include-sample copies all of it.
// - A table that would receive rows must be empty in Postgres. Only areas, places, projects and what hangs from
//   them may have rows: a row whose key is there already is skipped and counted, never overwritten. If the key belongs
//   to a different row there, or a copied row would point at a missing one, nothing is written.
// - Places are not copied where Postgres has some: `npm run db:reference` keeps them. The alerts' reading position is
//   taken from the source, or old price changes would be sent to buyers again.
// - One transaction. Every table is read back and compared before it is kept. No row's contents are printed.
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { copyDatabase, Refused } from "../lib/copy.ts";
import { connection } from "../lib/migrate.ts";

/** Every file with its size and time, to notice a site that is still writing. */
const state = (dir) =>
  readdirSync(dir, { recursive: true }).sort().map((f) => {
    const s = statSync(path.join(dir, f));
    return `${f} ${s.size} ${s.mtimeMs}`;
  }).join("\n");

function show(report, columns) {
  const lines = [columns.map(([head]) => head), ...report.map((r) => columns.map(([, value]) => String(value(r))))];
  const width = columns.map((_, i) => Math.max(...lines.map((l) => l[i].length)));
  for (const l of lines) console.log(l.map((v, i) => (i ? v.padStart(width[i]) : v.padEnd(width[i]))).join("  "));
}

let work, lite, client;
try {
  let args;
  try {
    args = parseArgs({ options: { from: { type: "string" }, yes: { type: "boolean" }, "include-sample": { type: "boolean" } } }).values;
  } catch (e) {
    throw new Refused(`${e.message}\nUsage: npm run db:copy -- --from FOLDER [--include-sample] [--yes]`);
  }
  const url = process.env.DATABASE_URL;
  const from = args.from || process.env.DATA_DIR;
  if (!url || !/^postgres(ql)?:\/\//.test(url)) throw new Refused("Set DATABASE_URL to the Postgres to copy into (postgres://...).");
  if (!from) throw new Refused("Say which folder to copy from: --from FOLDER, or DATA_DIR.");
  const files = path.join(from, "pg");
  // Opening a folder that is not there would make a new, empty database.
  if (!existsSync(path.join(files, "PG_VERSION"))) throw new Refused(`There is no built-in database in ${from}.`);
  console.log("The site must be stopped, and stay stopped until it runs on Postgres.\n");

  const before = state(files);
  const still = () => {
    if (state(files) !== before) throw new Refused("The built-in database changed while it was read. Stop the site and try again. Nothing was kept.");
  };
  work = mkdtempSync(path.join(tmpdir(), "navispaces-copy-"));
  cpSync(files, path.join(work, "pg"), { recursive: true });
  still();

  lite = new PGlite(path.join(work, "pg"));
  client = new pg.Client(connection(url));
  client.on("error", () => {}); // the query under way fails by itself
  await client.connect();
  const report = await copyDatabase({
    source: {
      rows: async (sql, params) => (await lite.query(sql, params, { rowMode: "array" })).rows,
      q: async (sql, params) => (await lite.query(sql, params)).rows,
    },
    target: {
      rows: async (text, values) => (await client.query({ text, values, rowMode: "array" })).rows,
      q: async (text, values) => (await client.query(text, values)).rows,
    },
    includeSample: args["include-sample"],
    write: args.yes,
    beforeCommit: still,
    planned(plan) {
      show(plan, [
        ["Table", (r) => r.table], ["In source", (r) => r.source], ["Sample, left", (r) => r.sample],
        ["In Postgres", (r) => r.target], ["There already", (r) => r.skipped], ["To copy", (r) => r.copy],
      ]);
      console.log();
      for (const r of plan) {
        if (r.differ) console.log(`Look at ${r.table}: ${r.differ} rows are in Postgres already but are not the same there. Postgres keeps its own. Put right in /admin what staff had changed.\n`);
      }
    },
  });
  if (args.yes) {
    show(report, [
      ["Table", (r) => r.table], ["Copied", (r) => r.copy], ["Read back", (r) => r.sum.rows],
      ["Source checksum", (r) => r.sum.source], ["Postgres checksum", (r) => r.sum.target],
    ]);
    console.log(`\nCopied ${report.reduce((n, r) => n + r.copy, 0)} rows. Every table matches.`);
  } else {
    console.log("Nothing was written. Add --yes to copy.");
  }
} catch (e) {
  // A database's own message can hold a value from a row, such as a phone number, so only its code is shown.
  const fromDatabase = e instanceof Error && "severity" in e;
  console.error(fromDatabase ? `The database refused: code ${e.code}${e.table ? `, table ${e.table}` : ""}${e.constraint ? `, ${e.constraint}` : ""}. Nothing was kept.` : e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {}); // ends an unfinished transaction too
  await lite?.close().catch(() => {});
  if (work) rmSync(work, { recursive: true, force: true });
}
