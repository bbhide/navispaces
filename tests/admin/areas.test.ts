import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PATCH as editArea } from "@/app/api/admin/areas/[slug]/route";
import { POST as confirmAll } from "@/app/api/admin/areas/confirm/route";
import { POST as addArea } from "@/app/api/admin/areas/route";
import { areaDots } from "@/lib/admin/areas";
import { addPoint, areaKm2, editable, MAX_KM2, overlaps, readBoundary } from "@/lib/admin/geojson";
import { adminProject } from "@/lib/catalog";
import { q, tx, type Query } from "@/lib/db";
import { loadAreas } from "@/lib/import/areas";
import { lockCatalogue } from "@/lib/import/assess";
import { runImport } from "@/lib/import/run";
import { clearCached, nodeForPoint } from "@/lib/nodes";
import type { Boundary } from "@/lib/types";
import { freshDb } from "../helpers";
import { fixture, folder } from "../import/extract-folder";
import { send, signIn } from "./helpers";

const box = (w: number, s: number, e: number, n: number): Boundary => ({ type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
const KHARGHAR = box(73.05, 19.03, 73.09, 19.07);
const NEW = "P99900000003"; // Sample Bluegate, in Kharghar

describe("an outline", () => {
  const read = (points: number[][]) => () => readBoundary(JSON.stringify({ type: "Polygon", coordinates: [points] }));

  test("is taken when it is simple, of a believable size and in the region", () => {
    expect(readBoundary(JSON.stringify(KHARGHAR))).toEqual(KHARGHAR);
    expect(areaKm2(KHARGHAR)).toBeCloseTo(18.6, 0);
    // A dent is not a crossing, and a point in the middle of a side is not either.
    expect(read([[73.05, 19.03], [73.07, 19.03], [73.09, 19.03], [73.09, 19.07], [73.07, 19.05], [73.05, 19.07], [73.05, 19.03]])).not.toThrow();
    // The same point twice running is one point.
    expect(readBoundary(JSON.stringify({ type: "Polygon", coordinates: [[[73.05, 19.03], ...(KHARGHAR.coordinates[0] as number[][])]] }))).toEqual(KHARGHAR);
  });

  test("is refused otherwise, saying why", () => {
    expect(read([[73.05, 19.03], [73.09, 19.07], [73.09, 19.03], [73.05, 19.07], [73.05, 19.03]])).toThrow(/crosses itself/);
    // Runs out along a line and back over it.
    expect(read([[73.05, 19.03], [73.09, 19.03], [73.12, 19.03], [73.09, 19.03], [73.09, 19.07], [73.05, 19.03]])).toThrow(/crosses itself/);
    // Meets itself at one point, like a figure of eight.
    expect(read([[73.05, 19.03], [73.07, 19.05], [73.09, 19.03], [73.09, 19.07], [73.07, 19.05], [73.05, 19.07], [73.05, 19.03]])).toThrow(/crosses itself/);
    expect(read([[73.05, 19.03], [73.09, 19.03], [73.09, 19.07], [73.05, 19.03]])).toThrow(/at least four points/);
    expect(read(box(73.0, 18.9, 73.2, 19.1).coordinates[0] as number[][])).toThrow(new RegExp(`cannot be saved\\. It covers about \\d+ sq km, and the limit for one area is ${MAX_KM2}\\.`));
    expect(read(box(73.05, 19.03, 73.0501, 19.0301).coordinates[0] as number[][])).toThrow(/too small/);
    expect(read(box(72.5, 19.03, 72.55, 19.07).coordinates[0] as number[][])).toThrow(/not near Navi Mumbai/);
    expect(read([[73.05, 19.03], [73.09, 19.03], [73.09, 19.07], [73.05, 19.07]])).toThrow(/end where it starts/);
  });

  test("overlap is found whether the shapes cross, or one holds the other", () => {
    expect(overlaps(KHARGHAR, box(73.08, 19.06, 73.12, 19.1))).toBe(true);
    expect(overlaps(KHARGHAR, box(73.06, 19.02, 73.07, 19.08))).toBe(true); // crosses with no corner inside
    expect(overlaps(KHARGHAR, box(73.06, 19.04, 73.07, 19.05))).toBe(true);
    expect(overlaps(box(73.06, 19.04, 73.07, 19.05), KHARGHAR)).toBe(true);
    expect(overlaps(KHARGHAR, box(73.1, 19.03, 73.12, 19.07))).toBe(false);
  });

  test("points go on the side that was clicked, or at the end", () => {
    const points = editable(KHARGHAR)!;
    expect(points).toHaveLength(4);
    expect(addPoint(points, [73.07, 19.03], 0)[1]).toEqual([73.07, 19.03]);
    expect(addPoint(points, [73.04, 19.05], null)[4]).toEqual([73.04, 19.05]);
    expect(editable({ type: "MultiPolygon", coordinates: [KHARGHAR.coordinates as number[][][], KHARGHAR.coordinates as number[][][]] })).toBeNull();
  });
});

describe("in admin", () => {
  beforeEach(async () => {
    await freshDb();
    clearCached();
    await signIn("data");
  });
  afterEach(() => vi.unstubAllEnvs());

  const save = (slug: string, boundary: Boundary | null) => send(editArea, { method: "PATCH", params: { slug }, body: { boundary: boundary ? JSON.stringify(boundary) : "" } });
  const project = async () => (await q<{ id: number; slug: string; tier: string; node: string | null; position_checked: boolean }>(
    "select p.* from projects p join phases h on h.project_id = p.id where h.rera_no = $1", [NEW]))[0];
  const state = async () => (await q<{ state: string; code: string | null }>("select state, code from position_reviews where project_id = $1", [(await project()).id]))[0];

  test("every draft can be confirmed together, once; outlines already confirmed and areas with none are left alone", async () => {
    await q("update nodes set boundary = $1, boundary_source = 'staff:y@example.com', centre_approximate = true where slug = 'kharghar'", [JSON.stringify(KHARGHAR)]);
    await q("update nodes set boundary = $1, boundary_status = 'confirmed', boundary_source = 'staff:x@example.com' where slug = 'ulwe'", [JSON.stringify(box(73.0, 18.95, 73.04, 18.99))]);
    await runImport({ dir: folder(fixture()), startedBy: "test", everything: true, today: "2026-12-23" });
    expect(await state()).toEqual({ state: "waiting", code: "draft-boundary" });

    const r = await send(confirmAll, { method: "POST", body: {} });
    expect(r.status).toBe(200);
    expect(r.json.confirmed).toContain("kharghar");
    expect(r.json.confirmed).not.toContain("ulwe");
    expect(r.json.trusted).toBeGreaterThan(0);
    expect(await state()).toEqual({ state: "trusted", code: null });
    expect(await q("select boundary_status, lat, lon, centre_approximate, boundary_source from nodes where slug = 'kharghar'"))
      .toEqual([{ boundary_status: "confirmed", lat: 19.05, lon: 73.07, centre_approximate: false, boundary_source: "staff:y@example.com" }]);
    expect(await q("select boundary_source from nodes where slug = 'ulwe'")).toEqual([{ boundary_source: "staff:x@example.com" }]);
    expect(await q("select 1 from nodes where boundary is not null and boundary_status = 'draft'")).toEqual([]);
    expect(await q("select 1 from audit where action = 'areas_confirm'")).toHaveLength(1);
    expect((await send(confirmAll, { method: "POST", body: {} })).status).toBe(400);
  });

  test("a draft trusts nothing; saving an outline works everything out again; removing it undoes that", async () => {
    await q("update nodes set boundary = $1 where slug = 'kharghar'", [JSON.stringify(KHARGHAR)]);
    await runImport({ dir: folder(fixture()), startedBy: "test", everything: true, today: "2026-12-23" });
    expect(await state()).toEqual({ state: "waiting", code: "draft-boundary" });
    expect((await project()).tier).toBe("held");

    const r = await save("kharghar", KHARGHAR);
    expect([r.status, r.json.warnings]).toEqual([200, []]);
    expect(r.json.trusted).toBe((await q("select 1 from position_reviews where state = 'trusted'")).length);
    expect(r.json.trusted).toBeGreaterThan(0);
    expect(await state()).toEqual({ state: "trusted", code: null });
    // Placed and in its tier, but nobody has accepted the pin, so nothing is public.
    expect(await project()).toMatchObject({ tier: "register", node: "kharghar", position_checked: false });
    expect((await adminProject((await project()).slug))!.reasons.map((x) => x.code)).toContain("position");

    await save("kharghar", null);
    expect(await state()).toEqual({ state: "waiting", code: "outside" });
    expect(await project()).toMatchObject({ tier: "held", node: null });
  });

  test("an outline staff removed does not come back from the file", async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "areas-")), "areas.json");
    writeFileSync(file, JSON.stringify({ nodes: [{ slug: "kharghar", name: "Kharghar", sort: 1, lat: 19.05, lon: 73.07, approximate: false, boundary: KHARGHAR }] }));
    const stored = async () => (await q("select boundary, boundary_status, boundary_source from nodes where slug = 'kharghar'"))[0];
    await tx((t) => loadAreas(t, file));
    expect(await stored()).toEqual({ boundary: KHARGHAR, boundary_status: "draft", boundary_source: "osm" });
    expect((await save("kharghar", null)).status).toBe(200);
    await tx((t) => loadAreas(t, file));
    expect(await stored()).toEqual({ boundary: null, boundary_status: "draft", boundary_source: "staff:data@example.com" });
  });

  /** Runs `other` while a transaction holds the import's lock, then does `writes` in that transaction. */
  async function whileImporting<T>(other: () => Promise<T>, writes: (t: Query) => Promise<unknown>): Promise<T> {
    let locked = () => {}, go = () => {};
    const isLocked = new Promise<void>((r) => { locked = r; }), mayGo = new Promise<void>((r) => { go = r; });
    const importing = tx(async (t) => {
      await lockCatalogue(t);
      locked();
      await mayGo;
      await writes(t);
    });
    await isLocked;
    const running = other();
    setTimeout(go, 500); // long enough for the other to be waiting
    const [, result] = await Promise.all([importing, running]);
    return result;
  }

  // On the embedded database these two only queue. On Postgres (`npm run test:pg`) the wrong order is a deadlock.
  test("saving an outline and an import that files a project in that area do not lock each other out", async () => {
    await runImport({ dir: folder(fixture()), startedBy: "test", everything: true, today: "2026-12-23" });
    const { id } = await project();
    const r = await whileImporting(() => save("kharghar", KHARGHAR), (t) => t("update projects set node = 'kharghar' where id = $1", [id]));
    expect(r.status).toBe(200);
  });

  test("nor do a dry run and a change to an area", async () => {
    const r = await whileImporting(
      () => runImport({ dir: folder(fixture()), startedBy: "test", everything: true, today: "2026-12-23", dryRun: true }),
      (t) => t("update nodes set sort = sort where slug = 'kharghar'"));
    expect(r.status).toBe("done");
  });

  test("a bad outline changes nothing, and an overlap is a warning", async () => {
    expect((await save("kharghar", KHARGHAR)).status).toBe(200);
    expect((await save("kharghar", box(73.0, 18.9, 73.2, 19.1))).status).toBe(400);
    expect(await q("select boundary, boundary_status from nodes where slug = 'kharghar'")).toEqual([{ boundary: KHARGHAR, boundary_status: "confirmed" }]);
    const r = await save("ulwe", box(73.08, 19.02, 73.1, 19.04));
    expect(r.status).toBe(200);
    expect(r.json.warnings).toEqual([expect.stringContaining("overlaps the outline of Kharghar")]);
  });

  test("nodeForPoint ignores a draft, and takes the smaller of two", async () => {
    const at = { lat: 19.05, lon: 73.07 };
    await q("update nodes set boundary = $1, boundary_status = 'draft' where slug = 'kharghar'", [JSON.stringify(KHARGHAR)]);
    clearCached();
    expect(await nodeForPoint(at)).toBeNull();
    await q("update nodes set boundary = $1, boundary_status = 'confirmed' where slug = 'panvel'", [JSON.stringify(box(73.04, 19.02, 73.1, 19.08))]);
    clearCached();
    expect((await nodeForPoint(at))?.slug).toBe("panvel");
    await q("update nodes set boundary_status = 'confirmed' where slug = 'kharghar'");
    clearCached();
    expect((await nodeForPoint(at))?.slug).toBe("kharghar");
  });

  test("the map gets every imported position, and tells the ones no outline can make good", async () => {
    const files = fixture();
    const one = files.phases.find((p) => p.registration_no === NEW)!;
    Object.assign(one, { geo_source: "pinloc-centroid", geo_confidence: "low" });
    await runImport({ dir: folder(files), startedBy: "test", everything: true, today: "2026-12-23" });
    const { dots } = await areaDots("kharghar");
    expect(dots.find((d) => d.lat === one.lat && d.lon === one.lng)).toMatchObject({ kind: "x" });
    expect(dots.some((d) => d.kind === "u")).toBe(true);
  });

  test("an area can be added, once", async () => {
    const add = (body: object) => send(addArea, { body });
    const body = { name: "Test Nagar", lat: "19.01", lon: "73.05" };
    const r = await add(body);
    expect([r.status, r.json]).toEqual([200, { slug: "test-nagar" }]);
    expect(await q("select name, published, boundary, boundary_status from nodes where slug = 'test-nagar'")).toEqual([{ name: "Test Nagar", published: false, boundary: null, boundary_status: "draft" }]);
    expect((await add(body)).status).toBe(409);
    expect((await add({ ...body, name: "test nagar", slug: "other" })).status).toBe(409);
    expect((await add({ ...body, name: "Near", slug: "near" })).status).toBe(400);
    expect((await add({ ...body, name: "Bad", slug: "Not An Address" })).status).toBe(400);
    expect((await add({ name: "Far", lat: 28.6, lon: 77.2 })).status).toBe(400);
    expect(await q("select action, target from audit")).toEqual([{ action: "area_add", target: "area:test-nagar" }]);
    await signIn("sales");
    expect((await add({ ...body, name: "Other" })).status).toBe(403);
  });
});
