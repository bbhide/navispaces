import { spawnSync } from "node:child_process";
import { beforeEach, expect, test } from "vitest";
import { invalidateCatalogue, allProjects } from "@/lib/catalog";
import { q, seed, tx } from "@/lib/db";
import { countSample, removeSample } from "../../scripts/load-sample-data.mjs";
import { freshDb } from "../helpers";

beforeEach(async () => {
  await freshDb();
  invalidateCatalogue();
});

/** One lead's whole trail, on a real project and on an invented one. */
async function trail(id: string, projects: number[]) {
  await q("insert into sessions (token, lead_id) values ($1, $1)", [id]);
  await q("insert into consent_log (lead_id, kind, granted, wording) values ($1, 'contact', true, 'words')", [id]);
  await q("insert into lead_notes (lead_id, staff_id, body) select $1, id, 'note' from staff", [id]);
  await q("insert into callback_requests (lead_id, slug) values ($1, 'real-towers')", [id]);
  for (const p of projects) {
    await q("insert into saved_projects (lead_id, project_id) values ($1, $2)", [id, p]);
    await q("insert into alerts (lead_id, project_id, changes) values ($1, $2, '{}')", [id, p]);
  }
}
const TABLES = ["visitors", "events", "sessions", "consent_log", "lead_notes", "callback_requests", "saved_projects", "alerts"];
const counts = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await q<{ n: number }>(`select count(*)::int as n from ${t}`))[0].n])));

test("removing the sample takes the invented leads and all they did, and nothing real", async () => {
  await allProjects(); // loads the sample
  await seed();
  const [{ id: real }] = await q<{ id: number }>("insert into projects (slug, node, tier, held_reason) values ('real-towers', 'panvel', 'held', 'x') returning id");
  const [{ id: invented }] = await q<{ id: number }>("select id from projects where sample limit 1");
  await q("insert into node_rates (node, year, rate, source, sample) values ('panvel', 1999, 1000, 'Real', false)");
  await q("insert into staff (email, name, role) values ('a@example.com', 'A', 'admin')");
  await q("insert into leads (id, phone) values ('real', '9811111111')");
  await q("insert into visitors (id, lead_id) values ('real-v', 'real'), ('nobody', null)");
  await q("insert into events (visitor_id, type, slug) values ('real-v', 'project_view', 'real-towers'), ('nobody', 'project_view', 'real-towers')");
  await trail("real", [real, invented]);
  await trail("sample-1", [real, invented]);

  const [{ n: rates }] = await q<{ n: number }>("select count(*)::int as n from node_rates where sample");
  const said = await countSample(q);
  const gone = await tx((t) => removeSample(t));
  expect(gone.leads).toBe(5);
  expect(gone.projects).toBeGreaterThan(5);
  expect(said).toEqual({ ...gone, rates });

  expect(await q("select id from leads")).toEqual([{ id: "real" }]);
  expect(await q("select slug from projects")).toEqual([{ slug: "real-towers" }]);
  expect(await q("select year from node_rates")).toEqual([{ year: 1999 }]);
  // The real lead's row for the invented project goes with the project; everything else of theirs stays.
  expect(await counts()).toEqual({ visitors: 2, events: 2, sessions: 1, consent_log: 1, lead_notes: 1, callback_requests: 1, saved_projects: 1, alerts: 1 });
  expect(await q("select lead_id from consent_log")).toEqual([{ lead_id: "real" }]);
  expect(await tx((t) => removeSample(t))).toEqual({ projects: 0, leads: 0 });
});

// The command itself needs a real server: `npm run test:pg`.
test.skipIf(!process.env.TEST_DB)("in production the command only counts until it is told --yes", async () => {
  await seed();
  const run = (...args: string[]) => spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "scripts/load-sample.mjs", "--remove", ...args],
    { env: { ...process.env, DATABASE_URL: process.env.TEST_DB, NODE_ENV: "production" }, encoding: "utf8" });
  const leads = async () => (await q("select id from leads")).length;
  const asked = run();
  expect([asked.status, asked.stdout, asked.stderr]).toEqual([1, expect.stringContaining("5 sample leads"), expect.stringContaining("--yes")]);
  expect(await leads()).toBe(5);
  expect(run("--yes")).toMatchObject({ status: 0, stdout: expect.stringContaining("Removed 0 sample projects and 5 sample leads.") });
  expect(await leads()).toBe(0);
});
