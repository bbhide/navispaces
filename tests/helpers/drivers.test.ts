import { inspect } from "node:util";
import { expect, test } from "vitest";
import { q, tx } from "@/lib/db";
import { address } from "./postgres";

// These run on the embedded database and, with TEST_DATABASE_URL, on a real server. Both must give the same answers.

test("the suite is on the database it was asked for", async () => {
  const [{ name }] = await q<{ name: string }>("select current_database() as name");
  if (process.env.TEST_DATABASE_URL) expect(process.env.TEST_DB).toBe(address(name));
  else expect(name).toBe("postgres");
});

test("every type the app reads arrives as the same JavaScript value", async () => {
  const [row] = await q(`select count(*) as count, sum(x) as sum_int, sum(x::bigint) as sum_big, avg(x) as avg_int, 1.50::numeric as num,
      0.1::float8 as f8, true as yes, null::int as nothing, '{"a": [1, null]}'::jsonb as js, '2026-01-31'::date as d,
      '2026-01-31 10:00+05:30'::timestamptz as at, array['a', null, 'b,c'] as texts, array[1, 2] as ints, array[3::bigint] as bigs,
      array['2026-01-31'::date] as dates
    from generate_series(1, 4) x`);
  expect(row).toEqual({
    count: 4, sum_int: 10, sum_big: "10", avg_int: "2.5000000000000000", num: "1.50",
    f8: 0.1, yes: true, nothing: null, js: { a: [1, null] }, d: new Date("2026-01-31T00:00:00Z"),
    at: new Date("2026-01-31T04:30:00Z"), texts: ["a", null, "b,c"], ints: [1, 2], bigs: [3],
    dates: [new Date("2026-01-31T00:00:00Z")],
  });
});

test("every kind of parameter the app sends is stored the same", async () => {
  const [row] = await q(
    `select $1::date as d, $2::timestamptz as at, $3::jsonb as js, $4::jsonb as js_list, $5::jsonb as js_text, $6::text[] as list, $7::int as n, $8::text as none, $9::date as day_of_date`,
    [
      "2026-01-31", new Date("2026-01-31T04:30:00Z"), { a: 1 }, JSON.stringify([{ a: 1 }]), JSON.stringify("x"), ["a", "b"], 7, undefined,
      new Date("2026-01-31T00:00:00Z"),
    ],
  );
  expect(row).toEqual({
    d: new Date("2026-01-31T00:00:00Z"), at: new Date("2026-01-31T04:30:00Z"), js: { a: 1 }, js_list: [{ a: 1 }], js_text: "x",
    list: ["a", "b"], n: 7, none: null, day_of_date: new Date("2026-01-31T00:00:00Z"),
  });
});

test("a transaction keeps one connection, and others do not see it until it is kept", async () => {
  const pid = "select pg_backend_pid() as pid";
  await tx(async (t) => {
    const ids = [await t<{ pid: number }>(pid), await t<{ pid: number }>(pid)].map((r) => r[0].pid);
    expect(ids[0]).toBe(ids[1]);
  });
  await q("insert into leads (id, phone) values ('drv', '9000000999')");
  // More at once than the pool has connections: they queue, none is lost, and row locks make the sum right.
  await Promise.all(Array.from({ length: 20 }, () => tx(async (t) => {
    const [l] = await t<{ score: number }>("select score from leads where id = 'drv' for update");
    await t("update leads set score = $1 where id = 'drv'", [l.score + 1]);
  })));
  expect(await q("select score from leads where id = 'drv'")).toEqual([{ score: 20 }]);
});

test("a failed query says what broke without the values it was given", async () => {
  const phone = "9876543210";
  await q("insert into leads (id, phone) values ('e1', $1)", [phone]);
  const failures = [
    q("insert into leads (id, phone) values ('e2', $1)", [phone]),
    tx((t) => t("insert into leads (id, phone) values ('e3', $1)", [phone])),
    q("select $1::text::int", [phone]),
    q("select $1::text from no_such_table", [phone]),
  ];
  const errors = await Promise.all(failures.map((f) => f.then(() => null, (e: Error & Record<string, unknown>) => e)));
  expect(errors.map((e) => e?.code)).toEqual(["23505", "23505", "22003", "42P01"]);
  expect(errors[0]).toMatchObject({ constraint: "leads_phone_key", message: expect.stringContaining("duplicate key") });
  expect(errors[3]).toMatchObject({ position: "22", sql: "select $1::text from no_such_table" });
  // inspect() is what console.error prints: every property, the stack and any cause.
  for (const e of errors) expect(inspect(e, { depth: 10, showHidden: true })).not.toContain(phone);
  const own = new Error("mine");
  await expect(tx(async () => { throw own; })).rejects.toBe(own);
});
