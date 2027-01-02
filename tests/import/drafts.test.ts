import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, expect, test } from "vitest";
import { areaKm2, readBoundary } from "@/lib/admin/geojson";
import { q, tx } from "@/lib/db";
import { inBoundary } from "@/lib/geo";
import { loadAreas } from "@/lib/import/areas";
import { assess } from "@/lib/import/assess";
import { runImport } from "@/lib/import/run";
import { clearCached, nodeForPoint } from "@/lib/nodes";
import type { Boundary } from "@/lib/types";
import { freshDb } from "../helpers";
import { fixture, folder } from "./extract-folder";

const { nodes } = JSON.parse(readFileSync(path.join(process.cwd(), "data/node-boundaries.json"), "utf8")) as {
  nodes: { slug: string; lat: number; lon: number; boundary: Boundary | null; boundary_source?: string }[];
};
const TODAY = "2026-12-23";

beforeEach(async () => {
  await freshDb();
  clearCached();
});

test("every drawn outline is one staff could save, small enough and simple enough to edit", () => {
  const drawn = nodes.filter((n) => n.boundary_source === "draft-voronoi");
  expect(drawn.length).toBeGreaterThan(0);
  for (const n of drawn) {
    const b = readBoundary(JSON.stringify(n.boundary));
    expect(areaKm2(b), n.slug).toBeLessThan(60);
    expect(b.coordinates, n.slug).toHaveLength(1);
    expect((b.coordinates[0] as number[][]).length, n.slug).toBeLessThanOrEqual(40);
  }
  // No two areas' drafts hold the same centre.
  for (const n of nodes) expect(drawn.filter((d) => inBoundary(n, d.boundary!)).length, n.slug).toBeLessThanOrEqual(1);
});

test("a drawn outline is loaded as a draft and counts for nothing until it is confirmed", async () => {
  await tx((t) => loadAreas(t));
  expect(await q("select boundary_status, boundary_source from nodes where slug = 'kharghar'")).toEqual([{ boundary_status: "draft", boundary_source: "draft-voronoi" }]);
  await runImport({ dir: folder(fixture()), startedBy: "test", everything: true, today: TODAY });
  const inKharghar = { lat: 19.0525, lon: 73.0735 };
  expect(await nodeForPoint(inKharghar)).toBeNull();
  expect(await q("select 1 from position_reviews where state = 'trusted'")).toEqual([]);
  expect(await q("select 1 from projects where tier = 'register' or node is not null")).toEqual([]);
  expect((await q<{ n: number }>("select count(*)::int as n from position_reviews where code = 'draft-boundary' and node = 'kharghar'"))[0].n).toBeGreaterThan(0);

  await q("update nodes set boundary_status = 'confirmed' where slug = 'kharghar'");
  await tx((t) => assess(t, "test", TODAY));
  clearCached();
  expect((await nodeForPoint(inKharghar))?.slug).toBe("kharghar");
  expect((await q<{ n: number }>("select count(*)::int as n from projects where tier = 'register' and node = 'kharghar'"))[0].n).toBeGreaterThan(0);
});

test("loading again replaces an older draft, and nothing staff confirmed, drew or removed", async () => {
  await tx((t) => loadAreas(t));
  const old = JSON.stringify({ type: "Polygon", coordinates: [[[73, 19], [73.01, 19], [73.01, 19.01], [73, 19.01], [73, 19]]] });
  await q("update nodes set boundary = $1 where slug in ('kharghar', 'ulwe')", [old]);
  await q("update nodes set boundary_status = 'confirmed' where slug = 'ulwe'");
  await q("update nodes set boundary = null, boundary_source = 'staff:data@example.com' where slug = 'nerul'");
  await tx((t) => loadAreas(t));
  const stored = async (slug: string) => (await q<{ boundary: Boundary | null }>("select boundary from nodes where slug = $1", [slug]))[0].boundary;
  expect(await stored("kharghar")).toEqual(nodes.find((n) => n.slug === "kharghar")!.boundary);
  expect(await stored("ulwe")).toEqual(JSON.parse(old));
  expect(await stored("nerul")).toBeNull();
});
