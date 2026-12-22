import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, expect, test } from "vitest";
import { q, seed, tx } from "@/lib/db";
import { migrate, migrationFiles } from "@/lib/migrate";
import { freshDb } from ".";

beforeEach(freshDb);

const count = async (table: string) => (await q<{ n: number }>(`select count(*)::int as n from ${table}`))[0].n;

test("a fresh database has every migration and no sample leads", async () => {
  const rows = await q<{ name: string }>("select name from schema_migrations order by name");
  expect(rows.map((r) => r.name)).toEqual(migrationFiles());
  expect(await count("leads")).toBe(0);
});

test("tx keeps everything or nothing", async () => {
  await tx(async (t) => {
    await t("insert into leads (id, phone) values ('a', '1')");
    await t("insert into leads (id, phone) values ('b', '2')");
  });
  expect(await count("leads")).toBe(2);
  const failing = tx(async (t) => {
    await t("insert into leads (id, phone) values ('c', '3')");
    throw new Error("stop");
  });
  await expect(failing).rejects.toThrow("stop");
  expect(await count("leads")).toBe(2);
});

test("the outer q is refused inside tx instead of hanging, and works again after", async () => {
  await expect(tx(() => q("select 1"))).rejects.toThrow("use the q it passes in");
  expect(await q("select 1 as one")).toEqual([{ one: 1 }]);
});

test("deleting a lead removes its browsers, events and sessions but keeps an unlinked consent record", async () => {
  await seed();
  await q("insert into sessions (token, lead_id) values ('t', 'sample-1')");
  await q("insert into consent_log (lead_id, kind, granted, wording) values ('sample-1', 'contact', true, 'w')");
  await q("delete from leads where id = 'sample-1'");
  expect(await q("select 1 from visitors where id = 'sample-visitor-1'")).toEqual([]);
  expect(await q("select 1 from events where visitor_id = 'sample-visitor-1'")).toEqual([]);
  expect(await count("sessions")).toBe(0);
  expect(await q("select lead_id from consent_log")).toEqual([{ lead_id: null }]);
  expect(await count("leads")).toBe(4);
});

test("a database made before migrations existed is brought up to date", async () => {
  const pg = new PGlite();
  // Only the first two files: later ones may change these tables again.
  const dir = mkdtempSync(path.join(tmpdir(), "migrations-"));
  const [first, second] = migrationFiles();
  try {
    for (const f of [first, second]) copyFileSync(path.join("db", "migrations", f), path.join(dir, f));
    await pg.exec(readFileSync(path.join("db", "migrations", first), "utf8"));
    await pg.exec(`
      insert into leads (id, phone) values ('l', '1');
      insert into visitors (id, lead_id) values ('v', 'l'), ('lost', 'gone');
      insert into events (visitor_id, type) values ('v', 'login'), ('nobody', 'login');
      insert into sessions (token, lead_id, created_at) values ('s', 'l', '2026-01-01Z'), ('x', 'gone', now());`);
    expect(await migrate(pg, dir)).toEqual([first, second]);
    expect(await migrate(pg, dir)).toEqual([]);
    const { rows } = await pg.query("select token, expires_at from sessions");
    expect(rows).toEqual([{ token: "s", expires_at: new Date("2026-03-02T00:00:00Z") }]);
    expect((await pg.query("select visitor_id from events")).rows).toEqual([{ visitor_id: "v" }]);
    expect((await pg.query("select lead_id from visitors where id = 'lost'")).rows).toEqual([{ lead_id: null }]);
  } finally {
    await pg.close();
    rmSync(dir, { recursive: true });
  }
});

test("a migration that fails leaves nothing behind", async () => {
  const pg = new PGlite();
  const dir = mkdtempSync(path.join(tmpdir(), "migrations-"));
  try {
    writeFileSync(path.join(dir, "0001_good.sql"), "create table good (id int);");
    writeFileSync(path.join(dir, "0002_bad.sql"), "create table half (id int); select nonsense;");
    await expect(migrate(pg, dir)).rejects.toThrow("0002_bad.sql");
    const { rows } = await pg.query("select to_regclass('good')::text as good, to_regclass('half')::text as half");
    expect(rows).toEqual([{ good: "good", half: null }]);
  } finally {
    await pg.close();
    rmSync(dir, { recursive: true });
  }
});
