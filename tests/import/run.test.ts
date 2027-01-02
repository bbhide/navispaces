import { writeFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";
import { POST as startImport } from "@/app/api/admin/imports/route";
import { POST as decideRoute } from "@/app/api/admin/review/[id]/route";
import { POST as recheckRoute } from "@/app/api/admin/review/recheck/route";
import { POST as trustedRoute } from "@/app/api/admin/review/trusted/route";
import { q, tx } from "@/lib/db";
import { assess } from "@/lib/import/assess";
import { freshness } from "@/lib/import/freshness";
import { reviewPage, trustedBatch, trustedBatches } from "@/lib/import/review";
import { freeSlug, runImport } from "@/lib/import/run";
import { SITE } from "@/lib/site";
import { call, freshDb, resetCookies } from "../helpers";
import { fixture, folder, many, type Files } from "./extract-folder";

const TODAY = "2026-12-23";
const run = (files: Files, more: object = {}) => runImport({ dir: folder(files), startedBy: "test", everything: true, today: TODAY, ...more });
const NEW = "P99900000003"; // Sample Bluegate, one phase, in Kharghar

const outline = (slug: string, w: number, s: number, e: number, n: number, status = "confirmed") =>
  q("update nodes set boundary = $2, boundary_status = $3 where slug = $1", [
    slug, JSON.stringify({ type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] }), status,
  ]);
interface P { id: number; slug: string; node: string | null; tier: string; held_reason: string | null; lat: number | null; position_checked: boolean; published: boolean }
const project = async (rera: string) =>
  (await q<P>("select p.* from projects p join phases h on h.project_id = p.id where h.rera_no = $1", [rera]))[0];
const review = async (id: number) => (await q<{ state: string; code: string | null; lat: number | null }>("select * from position_reviews where project_id = $1", [id]))[0];
const changes = () => q<{ field: string; old: string | null; new: string | null; source: string }>("select field, old, new, source from catalogue_changes order by id");

beforeEach(async () => {
  await freshDb();
  resetCookies();
});

describe("importing", () => {
  test("the first run creates, the second changes nothing and logs nothing", async () => {
    await outline("kharghar", 73.05, 19.03, 73.09, 19.07);
    const first = await run(fixture());
    expect(first).toMatchObject({ status: "done", registrations: 19, created: 19, changed: 0, bad: 0, projects_created: 15 });
    const all = "select md5(string_agg(t::text, '' order by t::text)) as h from";
    const tables = ["projects", "phases", "project_register", "phase_register", "register_filings", "register_configurations", "registered_prices", "position_reviews", "node_rates"];
    const state = async () => Promise.all(tables.map(async (t) => (await q<{ h: string }>(`${all} ${t} t`))[0].h));
    const before = await state();
    expect(await run(fixture())).toMatchObject({ status: "done", created: 0, changed: 0, unchanged: 19, projects_created: 0, prices_changed: 0 });
    expect(await state()).toEqual(before);
    expect(await changes()).toEqual([]);
  });

  test("a project holds its phases, and only what the filings say", async () => {
    await run(fixture());
    const { id, slug, published } = await project("P99900000001");
    expect([slug, published]).toEqual(["sample-amberfield", false]);
    const phases = await q("select rera_no, name, qr_url from phases where project_id = $1 order by sort", [id]);
    expect(phases).toEqual([
      { rera_no: "P99900000001", name: null, qr_url: null },
      { rera_no: "P99900000002", name: null, qr_url: null },
    ]);
    const [r] = await q("select name, developer, status, possession::text, towers, floors, units, read_on::text from project_register where project_id = $1", [id]);
    expect(r).toEqual({ name: "Sample Amberfield", developer: "Demo Homes", status: "under-construction", possession: "2028-06-30", towers: 3, floors: 17, units: 200, read_on: "2026-12-20" });
    const [h] = await q<{ possession_history: unknown }>("select possession_history from phase_register r join phases h on h.id = r.phase_id where rera_no = 'P99900000001'");
    expect(h.possession_history).toEqual([{ date: "2026-12-31", recordedOn: "2019-04-15" }, { date: "2027-12-31", recordedOn: null }]);
    // Two phases sold in the same quarter: 4 at 11,100 and 5 at 11,200.
    const [price] = await q("select rate, sales from registered_prices where project_id = $1 and quarter = '2025-10-01'", [id]);
    expect(price).toEqual({ rate: 11200, sales: 9 });
    // No brand and no unit detail stay unknown.
    const mist = await project("PR9990000000017");
    const [m] = await q("select developer, towers, floors from project_register where project_id = $1", [mist.id]);
    expect(m).toEqual({ developer: null, towers: null, floors: null });
    expect(mist.held_reason).toContain("Not enough register detail yet: project type");
  });

  test("a unit list that was never filed is not known, not zero; shops are not counted as homes", async () => {
    const [bare, other] = ["P99900000018", "P99900000019"].map((n) => fixture().phases.find((p) => p.registration_no === n)!);
    expect(bare).toMatchObject({ project_type: "Others", total_units: null, residential_units: null, registration_date: "2018-04-15" });
    expect(other).toMatchObject({ total_units: 50, residential_units: 40, non_residential_units: 10 });
    expect(fixture().unit_mix.filter((u) => u.registration_no === "P99900000019").map((u) => [u.unit_type, u.is_residential, u.total_units]))
      .toEqual([["Other", false, 10], ["Other", true, 40]]);
    await run(fixture());
    expect((await project("P99900000018")).held_reason).toBe("Not enough register detail yet: project type, number of flats");
    expect((await project("P99900000019")).held_reason).toBe("Its position on the map is not trusted yet");
  });

  test("a moved possession date is one change, under the name and format alerts use", async () => {
    await run(fixture());
    const files = fixture();
    files.phases.find((p) => p.registration_no === NEW)!.current_completion_date = "2028-09-30";
    expect(await run(files)).toMatchObject({ changed: 1, unchanged: 18 });
    expect(await changes()).toEqual([{ field: "possession", old: "2028-03", new: "2028-09", source: "import" }]);
    const [h] = await q<{ possession_history: unknown }>("select possession_history from phase_register r join phases h on h.id = r.phase_id where rera_no = $1", [NEW]);
    expect(h.possession_history).toEqual([{ date: "2028-03-31", recordedOn: null }, { date: "2028-09-30", recordedOn: "2026-12-20" }]);
  });

  test("where staff entered their own date, the register's move is not logged as the project's", async () => {
    await run(fixture());
    await q("insert into project_staff (project_id, possession) values ($1, '2029-01-01')", [(await project(NEW)).id]);
    const files = fixture();
    files.phases.find((p) => p.registration_no === NEW)!.current_completion_date = "2028-09-30";
    await run(files);
    expect((await changes()).map((c) => c.field)).toEqual(["register:possession"]);
  });

  test("what staff set survives a re-import", async () => {
    await outline("kharghar", 73.05, 19.03, 73.09, 19.07);
    await run(fixture());
    const { id } = await project(NEW);
    await q("insert into project_staff (project_id, name, rate_per_sqft) values ($1, 'Staff name', 9000)", [id]);
    await q("update projects set lat = 19.1, lon = 73.1, position_checked = true, node = 'ulwe', tier = 'full', published = true where id = $1", [id]);
    const byHand = await project("P99900000004");
    await q("update projects set tier = 'held', held_reason = 'The builder asked us to wait' where id = $1", [byHand.id]);
    await q("update phases set name = 'Phase A', qr_url = 'https://x.gov.in/1' where rera_no = $1", [NEW]);

    const files = fixture();
    for (const p of files.phases) Object.assign(p, { is_lapsed: true, project_name: `${p.project_name} II`, total_units: 50 });
    expect(await run(files)).toMatchObject({ status: "done", changed: 19 });
    expect(await project(NEW)).toMatchObject({ lat: 19.1, position_checked: true, node: "ulwe", tier: "full", published: true, slug: "sample-bluegate" });
    expect(await q("select name, rate_per_sqft from project_staff where project_id = $1", [id])).toEqual([{ name: "Staff name", rate_per_sqft: 9000 }]);
    expect(await q("select name, qr_url from phases where rera_no = $1", [NEW])).toEqual([{ name: "Phase A", qr_url: "https://x.gov.in/1" }]);
    expect(await project("P99900000004")).toMatchObject({ tier: "held", held_reason: "The builder asked us to wait" });
  });

  test("a dry run keeps nothing but its own record", async () => {
    expect(await run(fixture(), { dryRun: true })).toMatchObject({ status: "done", created: 19, projects_created: 15 });
    expect(await q("select id from projects")).toEqual([]);
    expect(await q("select dry_run, status, created from import_runs")).toEqual([{ dry_run: true, status: "done", created: 19 }]);
  });

  test("a flat type no longer filed goes, and the rest keep their rows", async () => {
    await run(fixture());
    const mix = () => q<{ id: number; bhk: number }>("select m.id, m.bhk from register_configurations m join phases h on h.id = m.phase_id where h.rera_no = $1 order by bhk", [NEW]);
    const before = await mix();
    const files = fixture();
    files.unit_mix = files.unit_mix.filter((u) => !(u.registration_no === NEW && u.unit_type === "3 BHK"));
    await run(files);
    expect(await mix()).toEqual(before.filter((m) => m.bhk !== 3));
  });

  test("long names that differ only in their number each get an address, and an old address is not taken", async () => {
    const files = many(4);
    const long = "Sample Residency With A Very Long Name That Goes On Beyond Seventy Letters Phase";
    for (const [i, p] of files.phases.entries()) p.project_name = i < 3 ? `${long} ${i + 1}` : "Old Address";
    await q("insert into projects (slug) values ('now-here')");
    await q("insert into slug_aliases (slug, project_id) select 'old-address', id from projects");
    expect(await run(files)).toMatchObject({ status: "done", projects_created: 4 });
    const slugs = async () => (await q<{ slug: string }>("select p.slug from projects p join phases h on h.project_id = p.id order by h.rera_no")).map((r) => r.slug);
    const first = await slugs();
    expect(first[0]).toBe("sample-residency-with-a-very-long-name-that-goes-on-beyond-seventy-let");
    expect(first.slice(1)).toEqual([
      "sample-residency-with-a-very-long-name-that-goes-on-bey-p88800000001",
      "sample-residency-with-a-very-long-name-that-goes-on-bey-p88800000002",
      "old-address-p88800000003",
    ]);
    expect(await run(files)).toMatchObject({ status: "done", projects_created: 0, unchanged: 4 });
    expect(await slugs()).toEqual(first);
    const taken = new Set(["a", "a-p1", "a-p1-2"]);
    expect([freeSlug("A", "P1", taken), freeSlug("!", "P1", taken), freeSlug("A", "P1", taken)]).toEqual(["a-p1-3", "p1", "a-p1-4"]);
  });

  test("a phase that gives no date does not take the project's away", async () => {
    await run(fixture());
    const files = fixture();
    files.phases.find((p) => p.registration_no === "P99900000001")!.current_completion_date = null;
    await run(files);
    const { id } = await project("P99900000001");
    expect(await q("select possession::text from project_register where project_id = $1", [id])).toEqual([{ possession: "2028-06-30" }]);
    expect((await changes()).filter((c) => c.field === "possession")).toEqual([]);
  });

  test("a bad progress row does not erase the figure we hold; a row truly gone does", async () => {
    const files = many(100);
    const [one] = fixture().progress;
    files.progress = files.phases.map((p) => ({ ...one, registration_no: p.registration_no, avg_pct: 40 }));
    await run(files);
    const pct = async () => (await q<{ n: number }>("select count(*)::int as n from phase_register where progress_pct = 40"))[0].n;
    expect(await pct()).toBe(100);
    files.progress[0].avg_pct = "much";
    expect(await run(files)).toMatchObject({ status: "done", bad: 1, changed: 0 });
    expect(await pct()).toBe(100);
    files.progress = files.progress.slice(1);
    await run(files);
    expect(await pct()).toBe(99);
  });

  test("a regrouping in the extract does not move a project's address or phases", async () => {
    await run(fixture());
    const files = fixture();
    for (const p of files.phases) if (p.registration_no === NEW) p.project_key = "sample-amberfield";
    const r = await run(files);
    expect(r).toMatchObject({ projects_created: 0 });
    expect(r.notes[0]).toContain("kept apart");
    expect((await project(NEW)).slug).toBe("sample-bluegate");
  });
});

describe("refusing", () => {
  test("a fall of more than 10%", async () => {
    await run(many(100));
    const ninety = many(90);
    expect(await run(ninety)).toMatchObject({ status: "done" });
    const r = await run(many(80));
    expect(r).toMatchObject({ status: "refused", created: 0, changed: 0 });
    expect(r.refused_reason).toContain("80 registrations; the last run had 90");
  });

  test("unless someone accepts it, which is recorded and sets the new number", async () => {
    await run(many(100));
    const r = await run(many(50), { acceptFall: true });
    expect(r).toMatchObject({ status: "done", registrations: 50 });
    expect(r.notes.join()).toContain("accepted by test");
    expect(await q("select fall_accepted_by from import_runs order by id")).toEqual([{ fall_accepted_by: null }, { fall_accepted_by: "test" }]);
    expect(await q("select who, target from audit where action = 'import_accept_fall'")).toEqual([{ who: "test", target: `import:${r.id}` }]);
    expect(await run(many(50))).toMatchObject({ status: "done" });
    expect((await run({ ...many(1), phases: [] }, { acceptFall: true })).status).toBe("refused");
  });

  test("but only for the number they were shown", async () => {
    await run(many(100));
    const other = await run(many(40), { acceptFall: true, fallSeen: 50 });
    expect(other).toMatchObject({ status: "refused", registrations: 40, created: 0 });
    expect(other.refused_reason).toMatch(/had 50 registrations.*has 40 registrations.*--accept-fall/);
    expect((await run(many(95), { acceptFall: true, fallSeen: 50 })).refused_reason).toContain("not a fall");
    expect(await run(many(40), { acceptFall: true, fallSeen: 40 })).toMatchObject({ status: "done" });
  });

  test("bad rows are counted and listed up to 2%, and refused above it", async () => {
    const files = many(100);
    files.phases[4].registration_no = "nonsense";
    files.phases[9].total_units = -1;
    expect(await run(files)).toMatchObject({ status: "done", created: 98, bad: 2 });
    const [row] = await q<{ bad_rows: { file: string; line: number; why: string }[] }>("select bad_rows from import_runs");
    expect(row.bad_rows.map((b) => [b.file, b.line])).toEqual([["phases.ndjson", 5], ["phases.ndjson", 10]]);
    files.phases[20].project_name = "";
    expect(await run(files)).toMatchObject({ status: "refused" });
  });

  test("a wrong version, a wrong count, a damaged file and a missing one", async () => {
    const start = (dir: string) => runImport({ dir, startedBy: "test", everything: true });
    expect((await start(folder(fixture(), { version: 2 }))).status).toBe("refused");
    const cut = folder(fixture());
    writeFileSync(path.join(cut, "prices.ndjson"), "");
    expect((await start(cut)).refused_reason).toContain("checksum");
    expect((await start("/nonexistent")).refused_reason).toContain("manifest.json is missing");
    expect(await q("select id from projects")).toEqual([]);
  });
});

describe("positions and tiers", () => {
  test("a draft outline trusts nothing; confirming it does", async () => {
    await outline("kharghar", 73.05, 19.03, 73.09, 19.07, "draft");
    await run(fixture());
    const { id, tier, node } = await project(NEW);
    expect([tier, node, (await review(id)).code]).toEqual(["held", null, "draft-boundary"]);
    await outline("kharghar", 73.05, 19.03, 73.09, 19.07);
    await run(fixture());
    expect(await project(NEW)).toMatchObject({ tier: "register", node: "kharghar", held_reason: null, lat: null, position_checked: false });
    expect((await review(id)).state).toBe("trusted");
    expect((await changes()).filter((c) => c.field === "tier").every((c) => c.old === "held" && c.new === "register")).toBe(true);
    const [rate] = await q("select sales, source, sample from node_rates where node = 'kharghar' and year = 2025");
    expect(rate).toEqual({ sales: 23, source: "Registered sales, middle rate", sample: false });
  });

  test("a point shared by more than three projects, and a pincode's centre, are never trusted", async () => {
    await outline("kharghar", 73.05, 19.03, 73.09, 19.07);
    const files = many(6);
    for (const p of files.phases.slice(0, 4)) p.lat = 19.05;
    Object.assign(files.phases[4], { geo_source: "pinloc-centroid", geo_confidence: "low" });
    await run(files);
    const rows = await q<{ code: string | null; lat: number | null }>("select code, lat from position_reviews order by project_id");
    expect(rows.map((r) => r.code)).toEqual(["shared-point", "shared-point", "shared-point", "shared-point", "pincode-centre", null]);
    expect(rows[4].lat).toBeNull();
    expect(await q("select id from projects where position_checked or lat is not null")).toEqual([]);
  });
});

test("a staff save made while the tiers are being worked out is not overwritten", async () => {
  await outline("kharghar", 73.05, 19.03, 73.09, 19.07);
  await run(fixture());
  const { id } = await project(NEW);
  await q("update projects set tier = 'held', tier_set_by = null, node = null, node_set_by = null where id = $1", [id]);
  await q("update projects set tier_set_by = null, node_set_by = null where id = $1", [id]);
  let locked!: () => void, finish!: () => void;
  const hasLock = new Promise<void>((r) => (locked = r)), mayFinish = new Promise<void>((r) => (finish = r));
  const save = tx(async (t) => {
    await t("update projects set node = 'ulwe', tier = 'held', held_reason = 'Staff say so' where id = $1", [id]);
    locked();
    await mayFinish;
  });
  await hasLock;
  const work = tx((t) => assess(t, "test", TODAY));
  await new Promise((r) => setTimeout(r, 300));
  finish();
  await Promise.all([save, work]);
  expect(await project(NEW)).toMatchObject({ node: "ulwe", tier: "held", held_reason: "Staff say so" });
});

describe("in admin", () => {
  const post = (handler: typeof decideRoute, body: object, params: Record<string, string> = {}) =>
    call(handler as never, { method: "POST", body, params, headers: { origin: new URL(SITE.url).origin } });
  beforeEach(async () => {
    process.env.STAFF_DEV_EMAIL = "data@example.com";
    await q("insert into staff (email, name, role) values ('data@example.com', 'Dee', 'data')");
  });

  test("accepting a moved pin checks the position and settles the tier; rejecting takes it off the list", async () => {
    await run(fixture());
    const { id } = await project(NEW);
    expect((await post(decideRoute, { action: "accept", lat: 19.06, lon: 73.06, node: "kharghar" }, { id: String(id) })).status).toBe(200);
    expect(await project(NEW)).toMatchObject({ lat: 19.06, position_checked: true, node: "kharghar", tier: "register", published: false });
    const other = await project("P99900000004");
    expect((await post(decideRoute, { action: "reject" }, { id: String(other.id) })).status).toBe(200);
    await run(fixture());
    expect((await review(other.id)).state).toBe("rejected");
    expect((await review(id)).state).toBe("accepted");
    expect((await q<{ action: string }>("select action from audit order by id")).map((a) => a.action)).toEqual(["position_accept", "position_reject"]);
  });

  test("a pin outside the chosen area's confirmed outline is refused", async () => {
    await outline("kharghar", 73.05, 19.03, 73.09, 19.07);
    await run(fixture());
    const r = await post(decideRoute, { action: "accept", lat: 18.9, lon: 73.06, node: "kharghar" }, { id: String((await project(NEW)).id) });
    expect(r.status).toBe(400);
    expect(r.json.error).toBe("This pin is outside the outline of Kharghar. Move the pin, or change the area first.");
  });

  test("one area's trusted positions are accepted together, as one action, without touching what staff set", async () => {
    await run(fixture());
    await outline("kharghar", 73.05, 19.03, 73.09, 19.07);
    expect((await post(recheckRoute as never, {})).json.changed).toBeGreaterThan(0);
    const trusted = await q<{ id: number }>("select project_id as id from position_reviews where state = 'trusted' order by 1");
    expect(trusted.length).toBeGreaterThan(3);
    // Staff moved one pin without checking it, checked another, and chose the area of a third.
    const [moved, checked, placed] = trusted.map((r) => r.id);
    await q("update projects set lat = 19.0401, lon = 73.0601 where id = $1", [moved]);
    await q("update projects set lat = 19.0402, lon = 73.0602, position_checked = true, position_checked_by = 'someone@example.com' where id = $1", [checked]);
    await q("update projects set node = 'ulwe' where id = $1", [placed]);
    const staffs = () => q("select id, lat, lon, node, position_checked, position_checked_by from projects where id = any($1::int[]) order by id", [[moved, checked, placed]]);
    const before = await staffs();

    const batch = (await trustedBatch("kharghar"))!;
    expect(batch.total).toBe(trusted.length - 3);
    expect(await trustedBatches()).toEqual([{ slug: "kharghar", name: "Kharghar", n: batch.total }]);
    expect((await post(trustedRoute as never, { area: "kharghar", key: "other" })).status).toBe(409);
    expect((await post(trustedRoute as never, { area: "ulwe", key: batch.key })).status).toBe(409);
    expect(await q("select id from projects where position_checked and id <> $1", [checked])).toEqual([]);

    const r = await post(trustedRoute as never, { area: "kharghar", key: batch.key });
    expect([r.status, r.json]).toEqual([200, { accepted: batch.total }]);
    const ids = trusted.map((t) => t.id).filter((id) => ![moved, checked, placed].includes(id));
    expect(await q("select id from projects where position_checked_by = 'data@example.com' and position_checked and lat is not null and node = 'kharghar' and not published order by id")).toEqual(ids.map((id) => ({ id })));
    expect(await staffs()).toEqual(before);
    expect(await q("select target, detail from audit where action = 'positions_accept'")).toEqual([{ target: "area:kharghar", detail: { count: ids.length, ids } }]);
    expect(await q("select action from audit where action = 'position_accept'")).toEqual([]);
    expect(await trustedBatch("kharghar")).toBeNull();
    expect((await post(trustedRoute as never, { area: "kharghar", key: batch.key })).status).toBe(409);
  });

  test("a batch is refused once its outline has changed", async () => {
    await outline("kharghar", 73.05, 19.03, 73.09, 19.07);
    await run(fixture());
    const { key } = (await trustedBatch("kharghar"))!;
    await outline("kharghar", 73.05, 19.03, 73.09, 19.07, "draft");
    expect(await trustedBatch("kharghar")).toBeNull();
    expect((await post(trustedRoute as never, { area: "kharghar", key })).status).toBe(409);
    expect(await q("select id from projects where position_checked")).toEqual([]);
  });

  test("the age of the records, and the pages it hides", async () => {
    await outline("kharghar", 73.05, 19.03, 73.09, 19.07);
    await run(fixture());
    await post(trustedRoute as never, { area: "kharghar", key: (await trustedBatch("kharghar"))!.key });
    await q("update phases set qr_url = 'https://example.test/1'"); // so that age is all that is wrong
    await q("update project_register set read_on = current_date - 60");
    const register = await q<{ id: number }>("select id from projects where tier = 'register' and position_checked order by id");
    await q("update projects set published = true where id = $1", [register[0].id]);
    expect(await freshness()).toMatchObject({ hidden: 1, waiting: register.length - 1, extractAt: new Date("2026-12-23T00:00:00Z") });
    await q("update project_register set read_on = current_date");
    expect(await freshness()).toMatchObject({ hidden: 0, waiting: 0 });
  });

  test("a position checked on the project's own page leaves the queue at once, and comes back if unchecked", async () => {
    await run(fixture());
    const { id } = await project(NEW);
    const waiting = async () => (await reviewPage({ state: "waiting", page: 1 })).items.some((i) => i.id === id);
    expect(await waiting()).toBe(true);
    await q("update projects set lat = 19.05, lon = 73.07, position_checked = true where id = $1", [id]);
    expect(await waiting()).toBe(false);
    const accepted = await reviewPage({ state: "accepted", page: 1 });
    expect(accepted).toMatchObject({ total: 1, items: [{ id, lat: 19.05, lon: 73.07 }] });
    expect((await post(decideRoute, { action: "reject" }, { id: String(id) })).status).toBe(409);
    await run(fixture());
    expect((await review(id)).state).toBe("accepted");
    await q("update projects set position_checked = false where id = $1", [id]);
    expect(await waiting()).toBe(true);
  });

  test("starting a run needs the data role and a folder", async () => {
    delete process.env.RERA_EXTRACT_DIR;
    expect((await post(startImport as never, { dryRun: false })).status).toBe(503);
    process.env.RERA_EXTRACT_DIR = folder(fixture());
    expect((await post(startImport as never, { dryRun: false })).status).toBe(200);
    expect(await q("select status, started_by from import_runs")).toEqual([{ status: "done", started_by: "data@example.com" }]);
    expect((await post(startImport as never, { dryRun: false, acceptFall: true })).status).toBe(403);
    await q("update staff set role = 'admin'");
    expect((await post(startImport as never, { dryRun: false, acceptFall: true })).status).toBe(400);
    expect((await post(startImport as never, { dryRun: false, acceptFall: true, registrations: 19 })).status).toBe(200);
    await post(startImport as never, { dryRun: false, acceptFall: true, registrations: 16 });
    expect((await q("select status from import_runs order by id desc limit 1"))[0]).toEqual({ status: "refused" });
    await q("update staff set role = 'sales'");
    expect((await post(startImport as never, { dryRun: true })).status).toBe(403);
  });
});
