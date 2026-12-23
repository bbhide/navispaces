import { execFile } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { POST as request } from "@/app/api/otp/request/route";
import { POST as verify } from "@/app/api/otp/verify/route";
import { queueAlerts } from "@/lib/alerts";
import { allProjects, invalidateCatalogue, logChanges } from "@/lib/catalog";
import { closeDb, q, seed, tx } from "@/lib/db";
import { connection } from "@/lib/migrate";
import { createSession, insertEvent } from "@/lib/session";
import { saveProject } from "@/lib/saved";
import { browser } from "../helpers";
import { address, dropDatabase, newName, onServer } from "../helpers/postgres";

// Runs the command itself, from a built-in database on disk to a Postgres of its own. Needs TEST_DATABASE_URL.

const PHONES = ["9812345670", "9812345671"];
const dirs: string[] = [];
let from: string;
let target: string;
let name: string;

const folder = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "navispaces-copy-test-"));
  dirs.push(dir);
  return dir;
};

function copy(args: string[] = [], env: Record<string, string> = {}): Promise<{ code: number; out: string }> {
  return new Promise((done) =>
    execFile(
      process.execPath,
      ["--experimental-strip-types", "--no-warnings", "scripts/copy-to-postgres.mjs", ...args],
      { env: { PATH: process.env.PATH!, DATABASE_URL: target, DATA_DIR: from, NODE_ENV: "test", ...env } },
      (e, stdout, stderr) => done({ code: e ? Number(e.code) : 0, out: stdout + stderr }),
    ));
}

async function onTarget<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const client = new Client(connection(target));
  await client.connect();
  try {
    return (await client.query(sql, params)).rows as T[];
  } finally {
    await client.end();
  }
}
const n = async (table: string) => (await onTarget<{ n: number }>(`select count(*)::int as n from ${table}`))[0].n;

/** A copy of the source folder, changed by some SQL. */
async function changed(sql: string): Promise<string> {
  const dir = folder();
  cpSync(from, dir, { recursive: true });
  const db = new PGlite(path.join(dir, "pg"));
  await db.exec(sql);
  await db.close();
  return dir;
}

const contents = (dir: string) =>
  createHash("sha256").update(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
    .map((f) => path.join(f.parentPath, f.name)).sort().map((f) => f + createHash("sha256").update(readFileSync(f)).digest("hex")).join()).digest("hex");

/** Signs a buyer in through the site's own routes. */
async function buyer(phone: string): Promise<string> {
  const { call } = browser();
  const headers = { origin: "http://localhost:3000", "user-agent": "Mozilla/5.0 (test) Safari/605" };
  const asked = await call(request, { method: "POST", headers, body: { phone } });
  expect(asked.status).toBe(200);
  const done = await call(verify, { method: "POST", headers, body: { phone, code: asked.json.demoCode, consentContact: true, consentAlerts: true } });
  expect(done.status).toBe(200);
  return (await q<{ id: string }>("select id from leads where phone = $1", [phone]))[0].id;
}

describe.skipIf(!process.env.TEST_DATABASE_URL)("db:copy", () => {
  beforeAll(async () => {
    // The app's functions write to a built-in database here, not to this file's Postgres.
    await closeDb();
    await dropDatabase();
    from = folder();
    process.env.DATA_DIR = from;
    await seed();
    invalidateCatalogue();
    expect((await allProjects()).length).toBeGreaterThan(10); // loads the sample projects and the places
    const ids = [await buyer(PHONES[0]), await buyer(PHONES[1])];
    const [sample] = await q<{ slug: string }>("select slug from projects where sample and published order by id limit 1");
    expect(await saveProject(ids[0], sample.slug)).toBe("saved");

    // A real project, with the kinds of value that are easy to spoil on the way.
    const [{ id }] = await q<{ id: number }>("insert into projects (slug, node, tier, published) values ('real-one', 'panvel', 'full', true) returning id");
    await q("update projects set tier_set_by = null where id = $1", [id]);
    await q(`insert into project_staff (project_id, name, maintenance_per_sqft, amenities, last_checked, description)
             values ($1, 'Real "One", \\ {null}', 0.1, '["Pool", {"a": 1.50, "b": null}]', '2026-12-01', E'line\\nतळोजा')`, [id]);
    await q("insert into saved_projects (lead_id, project_id) values ($1, $2)", [ids[0], id]);
    await tx((t) => logChanges(t, id, "import", [{ field: "possession", old: "2028-06", new: "2028-12" }]));
    expect(await queueAlerts()).toBe(1);
    // The newest change is a sample project's, so the highest number used is one that stays behind.
    await q("insert into catalogue_changes (project_id, field, new, source) select id, 'status', 'ready', 'import' from projects where slug = $1", [sample.slug]);
    await queueAlerts();
    await tx((t) => insertEvent(t, "11111111-1111-4111-8111-111111111111", "compare", null, { slugs: ["real-one", "x"] }, null));
    await q("insert into staff (email, name, role) values ('asha@example.com', 'Asha', 'sales')");
    await q("insert into audit (who, action, detail) values ('asha@example.com', 'x', '{\"n\": 12345678901234567890}')");
    await q("update leads set owner_id = 1 where id = $1", [ids[0]]);
    await q("update projects set updated_at = '2026-01-02 03:04:05.678901+05:30' where id = $1", [id]); // last: the triggers move it
    await closeDb();
  }, 60_000);

  beforeEach(async () => {
    name = newName();
    await onServer(`create database ${name} template ${process.env.TEST_DB_TEMPLATE}`);
    target = address(name);
  });
  afterEach(async () => {
    await closeDb();
    delete process.env.TEST_DB;
    await onServer(`drop database if exists ${name} with (force)`);
  });
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

  test("a dry run says what it would do and writes nothing", async () => {
    const was = contents(from);
    const { code, out } = await copy();
    expect(out).toContain("Nothing was written. Add --yes to copy.");
    expect(out).toContain("must be stopped");
    expect(out).toMatch(/^leads +7 +5 +0 +0 +2$/m); // source, sample, Postgres, there already, to copy
    expect(code).toBe(0);
    expect([await n("leads"), await n("events"), await n("projects")]).toEqual([0, 0, 0]);
    expect(contents(from)).toBe(was);
  });

  test("copies everything real, exactly, and leaves the sample behind", async () => {
    const was = contents(from);
    const { code, out } = await copy(["--yes"]);
    expect(out).toContain("Every table matches.");
    expect(code).toBe(0);
    expect(contents(from)).toBe(was);
    for (const secret of [...PHONES, "9000000101", "asha@example.com", "real-one"]) expect(out).not.toContain(secret);
    // Two lines a table, the second with two equal checksums.
    const sums = [...out.matchAll(/^(\w+) +(\d+) +(\d+) +([0-9a-f]{16}) +([0-9a-f]{16})$/gm)];
    expect(sums.length).toBeGreaterThan(30);
    for (const [, , copied, back, a, b] of sums) expect([back, b]).toEqual([copied, a]);

    expect(await onTarget("select phone from leads order by phone")).toEqual(PHONES.map((phone) => ({ phone })));
    expect(await n("leads where is_sample")).toBe(0);
    expect(await n("projects where sample")).toBe(0);
    expect(await n("node_rates where sample")).toBe(0);
    expect(await n("visitors where id like 'sample-%'")).toBe(0);
    expect([await n("saved_projects"), await n("alerts"), await n("sessions"), await n("consent_log"), await n("audit")]).toEqual([1, 1, 2, 4, 1]);
    // The triggers did not put their own mark on what was copied, and are on again.
    expect(await onTarget("select tier_set_by, updated_at = '2026-01-01 21:34:05.678901+00' as exact from projects")).toEqual([{ tier_set_by: null, exact: true }]);
    await expect(onTarget("delete from audit")).rejects.toThrow(/cannot be changed/);
    expect(await onTarget("select detail::text as d from audit")).toEqual([{ d: '{"n": 12345678901234567890}' }]);

    // An independent look: the same rows, asked of both in the same words.
    const lite = new PGlite(path.join(await changed("select 1"), "pg"));
    for (const [table, where] of [["project_staff", "name like 'Real%'"], ["events", "visitor_id not like 'sample-%'"], ["leads", "not is_sample"], ["alerts", "true"], ["projects", "not sample"]]) {
      const sql = `select t::text as r from (select * from ${table} where ${where}) t order by 1`;
      await lite.exec("set timezone = 'UTC'");
      await onServer(`alter database ${name} set timezone = 'UTC'`);
      const mine = (await lite.query(sql)).rows;
      expect(mine.length).toBeGreaterThan(0);
      expect(await onTarget(sql)).toEqual(mine);
    }
    await lite.close();
  });

  test("the site carries on from there: sign-in, events and alerts", async () => {
    expect((await copy(["--yes"])).code).toBe(0);
    process.env.TEST_DB = target; // the app, now on Postgres
    invalidateCatalogue();
    const top = (await q<{ id: number }>("select max(id) as id from events"))[0].id;
    const id = await buyer("9812345672");
    expect((await q<{ id: number }>("select max(id) as id from events"))[0].id).toBeGreaterThan(top);
    await createSession(q, id);
    // Old changes are not sent again, and a new one is seen: its number is above the reading position.
    expect(await queueAlerts()).toBe(0);
    const [p] = await q<{ id: number }>("select id from projects where slug = 'real-one'");
    await q("update alerts set status = 'sent', sent_at = now()");
    await tx((t) => logChanges(t, p.id, "import", [{ field: "possession", old: "2028-12", new: "2029-03" }]));
    expect(await queueAlerts()).toBe(1);
    await q("insert into projects (slug) values ('next-one')");
    await q("insert into staff (email, name, role) values ('b@example.com', 'B', 'data')");
  });

  test("--include-sample copies the invented rows too", async () => {
    expect((await copy(["--yes", "--include-sample"])).code).toBe(0);
    expect(await n("leads where is_sample")).toBe(5);
    expect(await n("projects where sample")).toBeGreaterThan(10);
    expect(await n("saved_projects")).toBe(2);
  });

  test("a lead table with rows is refused, and so is a second run", async () => {
    await onTarget("insert into leads (id, phone) values ('x', '9812345679')");
    const refused = await copy(["--yes"]);
    expect(refused.code).toBe(1);
    expect(refused.out).toContain("leads: Postgres already has 1 rows");
    expect([await n("leads"), await n("events")]).toEqual([1, 0]);
    await onTarget("delete from leads");
    expect((await copy(["--yes"])).code).toBe(0);
    const events = await n("events");
    const again = await copy(["--yes"]);
    expect(again.code).toBe(1);
    expect(again.out).toContain("leads: Postgres already has 2 rows");
    expect(await n("events")).toBe(events);
  });

  test("migrations that differ are refused, either way round", async () => {
    await onTarget("delete from schema_migrations where name like '0090%'");
    const behind = await copy(["--yes"]);
    expect(behind.out).toContain("Postgres is missing 0090_refused_sends.sql. Run: npm run db:migrate");
    await onTarget("insert into schema_migrations (name) values ('0090_refused_sends.sql'), ('9999_later.sql')");
    const ahead = await copy(["--yes"]);
    expect(ahead.out).toContain("The built-in database is missing 9999_later.sql");
    expect([behind.code, ahead.code, await n("leads")]).toEqual([1, 1, 0]);
  });

  test("areas already there are kept as they are, and staff's differing ones are pointed out", async () => {
    const dir = await changed("update nodes set name = 'Edited' where slug = 'ulwe'; insert into nodes (slug, name, lat, lon) values ('new-area', 'N', 19, 73)");
    await onTarget("insert into places (name, kind, lat, lon) values ('Only here', 'mall', 19, 73)");
    const { code, out } = await copy(["--yes"], { DATA_DIR: dir });
    expect(out).toContain("Look at nodes: 1 rows");
    expect(code).toBe(0);
    expect(await onTarget("select name from nodes where slug in ('ulwe', 'new-area') order by 1")).toEqual([{ name: "N" }, { name: "Ulwe" }]);
    expect(await n("places")).toBe(1);
  });

  test("a project number that is another project there stops everything", async () => {
    const [real] = await (async () => {
      const db = new PGlite(path.join(await changed("select 1"), "pg"));
      const { rows } = await db.query<{ id: number }>("select id from projects where slug = 'real-one'");
      await db.close();
      return rows;
    })();
    await onTarget("insert into projects (id, slug) overriding system value values ($1, 'someone-else')", [real.id]);
    const { code, out } = await copy(["--yes"]);
    expect(code).toBe(1);
    expect(out).toContain("projects: 1 rows have the number or the name of a different row");
    expect(await n("leads")).toBe(0);
  });

  test("a saved project that would be missing stops everything", async () => {
    const dir = await changed("alter table saved_projects drop constraint saved_projects_project_id_fkey; insert into saved_projects select id, 987654 from leads where not is_sample limit 1");
    const { code, out } = await copy(["--yes"], { DATA_DIR: dir });
    expect(code).toBe(1);
    // The one added, and the save of a sample project, which without the constraint is not removed with it.
    expect(out).toContain("saved_projects: 2 rows point (project_id) at rows of projects that would not be in Postgres.");
    expect(await n("leads")).toBe(0);
  });

  test("it needs a Postgres address and a folder with a database, and one run at a time", async () => {
    expect(await copy([], { DATABASE_URL: "" })).toMatchObject({ code: 1, out: expect.stringContaining("Set DATABASE_URL") });
    expect(await copy([], { DATA_DIR: "" })).toMatchObject({ code: 1, out: expect.stringContaining("which folder") });
    expect(await copy(["--from", folder()])).toMatchObject({ code: 1, out: expect.stringContaining("no built-in database") });
    const other = new Client(connection(target));
    await other.connect();
    await other.query("select pg_advisory_lock(727001)");
    expect(await copy()).toMatchObject({ code: 1, out: expect.stringContaining("Another copy or a migration") });
    await other.end();
  });
});
