import { beforeEach, expect, test } from "vitest";
import { POST as events } from "@/app/api/events/route";
import { q } from "@/lib/db";
import { READING_CAP_SECONDS } from "@/lib/interest";
import { LIMITS } from "@/lib/limits";
import { purge } from "@/scripts/retention.mjs";
import { browser, freshDb } from "../helpers";

const SLUG = "karnala-heights-panvel";
const OTHER = "hillcrest-kharghar";
let me: ReturnType<typeof browser>;
const post = (body: unknown, extra: Record<string, string> = {}) =>
  me.call(events, { method: "POST", body, headers: { origin: "http://localhost:3000", "user-agent": "Mozilla/5.0 (test) Safari/605", ...extra } });
const read = (seconds: unknown, slug: string | null = SLUG) => post({ type: "dwell", slug, meta: { seconds } });
const rows = () => q<{ slug: string; meta: object }>("select slug, meta from events order by id");

beforeEach(async () => {
  await freshDb();
  me = browser();
});

test("reading time is taken only as 1 to 60 whole seconds on a known project", async () => {
  for (const bad of [0, -5, 61, 1.5, "30", null, undefined]) expect((await read(bad)).status).toBe(400);
  expect((await post({ type: "dwell", slug: SLUG })).status).toBe(400);
  expect((await read(30, null)).status).toBe(400);
  expect((await read(30, "no-such-project")).status).toBe(400);
  expect(await rows()).toEqual([]);
  for (const good of [1, 60]) expect((await read(good)).status).toBe(200);
  expect(await rows()).toEqual([{ slug: SLUG, meta: { seconds: 61 } }]);
});

test("a day's reading of one project is one row and stops at the cap", async () => {
  await read(30);
  await q("update events set meta = $1", [JSON.stringify({ seconds: READING_CAP_SECONDS - 10 })]);
  await read(30);
  await read(30);
  await read(30, OTHER);
  expect(await rows()).toEqual([{ slug: SLUG, meta: { seconds: READING_CAP_SECONDS } }, { slug: OTHER, meta: { seconds: 30 } }]);
  // The next day starts a row of its own.
  await q("update events set created_at = created_at - interval '1 day'");
  await read(20);
  expect((await rows()).at(-1)).toEqual({ slug: SLUG, meta: { seconds: 20 } });
});

test("a tool is taken only by a name on the list, and nothing else is kept with it", async () => {
  for (const tool of ["hammer", "toString", 1, null]) expect((await post({ type: "tool", slug: SLUG, meta: { tool } })).status).toBe(400);
  expect((await post({ type: "tool", slug: null, meta: { tool: "map" } })).status).toBe(400);
  expect((await post({ type: "tool", slug: "no-such-project", meta: { tool: "map" } })).status).toBe(400);
  expect((await post({ type: "tool", slug: SLUG, meta: { tool: "map", phone: "9000000001" } })).status).toBe(200);
  expect((await post({ type: "tool", meta: { tool: "walkthrough" } })).status).toBe(200);
  expect(await rows()).toEqual([{ slug: SLUG, meta: { tool: "map" } }, { slug: null, meta: { tool: "walkthrough" } }]);
});

test("the rules for other events hold: bots, other sites, the daily limit and retention", async () => {
  expect((await post({ type: "dwell", slug: SLUG, meta: { seconds: 30 } }, { "user-agent": "Googlebot" })).status).toBe(200);
  expect((await post({ type: "dwell", slug: SLUG, meta: { seconds: 30 } }, { origin: "https://evil.example" })).status).toBe(403);
  expect(await rows()).toEqual([]);

  const { vid } = (await read(30)).cookies;
  await post({ type: "tool", slug: SLUG, meta: { tool: "map" } });
  await q("insert into events (visitor_id, type) select $1, 'search' from generate_series(3, $2)", [vid, LIMITS.eventsPerDay]);
  expect((await read(30)).status).toBe(429);

  await q("update events set created_at = now() - interval '95 days'");
  await purge(q);
  expect(await rows()).toEqual([]);
});

test("reading by a verified buyer updates their score", async () => {
  const { vid } = (await read(60)).cookies;
  await q("insert into leads (id, phone) values ('l1', '9000000001')");
  await q("update visitors set lead_id = 'l1' where id = $1", [vid]);
  await read(60);
  expect(await q("select score, score_reasons from leads")).toEqual([
    { score: 1, score_reasons: [{ label: "Read Karnala Heights for 2 minutes", points: 1 }] },
  ]);
});
