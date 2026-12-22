import { z } from "zod";
import { audit } from "@/lib/audit";
import { q, tx } from "@/lib/db";
import { inBoundary } from "@/lib/geo";
import type { Staff } from "@/lib/staff";
import type { Boundary, NodeInfo } from "@/lib/types";
import { number, required } from "./fields";
import { readBoundary } from "./geojson";
import { Refusal } from "./http";
import { refresh, type FieldChange } from "./save";

/**
 * Any part may be left out. `boundary` is GeoJSON text; empty removes the boundary. Staff see the shape on a map
 * before they save it, so saving one confirms it. An unconfirmed outline, such as one from OpenStreetMap, counts for nothing.
 */
export const areaBody = z.object({
  name: required("The name", 60).optional(),
  lat: number("Latitude", 18, 20, false).refine((v) => v !== null, "Latitude is needed.").optional(),
  lon: number("Longitude", 72, 74, false).refine((v) => v !== null, "Longitude is needed.").optional(),
  boundary: z.string().optional(),
  published: z.boolean().optional(),
});

export interface Area extends NodeInfo {
  boundary_status: "draft" | "confirmed";
  boundary_source: string | null;
  centre_approximate: boolean;
}
const AREA = "select slug, name, lat, lon, boundary, published, boundary_status, boundary_source, centre_approximate from nodes";

export const listAreas = () =>
  q<Area & { projects: number }>(`select n.*, (select count(*)::int from projects p where p.node = n.slug) as projects from (${AREA} order by sort, name) n`);

export async function getArea(slug: string): Promise<Area | undefined> {
  return (await q<Area>(`${AREA} where slug = $1`, [slug]))[0];
}

export async function saveArea(staff: Pick<Staff, "email">, slug: string, b: z.output<typeof areaBody>): Promise<void> {
  let boundary: Boundary | null | undefined;
  if (b.boundary !== undefined) {
    try {
      boundary = b.boundary.trim() ? readBoundary(b.boundary) : null;
    } catch (e) {
      throw new Refusal((e as Error).message);
    }
  }
  const projects = await tx(async (run) => {
    const [old] = await run<Area>(`${AREA} where slug = $1 for update`, [slug]);
    if (!old) throw new Refusal("There is no such area.", 404);
    const next = {
      name: b.name ?? old.name, lat: b.lat ?? old.lat, lon: b.lon ?? old.lon, published: b.published ?? old.published,
      boundary: boundary === undefined ? old.boundary : boundary,
    };
    const moved = next.lat !== old.lat || next.lon !== old.lon;
    // A centre that was only a guess gives way to the middle of the outline, unless one was typed.
    if (boundary && old.centre_approximate && !moved) Object.assign(next, middle(boundary));
    const redrawn = boundary !== undefined && JSON.stringify(boundary) !== JSON.stringify(old.boundary);
    await run(
      `update nodes set name = $2, lat = $3, lon = $4, published = $5, boundary = $6, boundary_status = $7, boundary_source = $8,
         centre_approximate = $9 where slug = $1`,
      [
        slug, next.name, next.lat, next.lon, next.published, next.boundary && JSON.stringify(next.boundary),
        boundary === undefined ? old.boundary_status : boundary ? "confirmed" : "draft",
        redrawn ? (boundary ? `staff:${staff.email}` : null) : old.boundary_source,
        old.centre_approximate && !moved && !boundary,
      ],
    );
    const changes: FieldChange[] = (["name", "lat", "lon", "published"] as const)
      .filter((k) => old[k] !== next[k]).map((k) => ({ field: k, from: old[k], to: next[k] }));
    // The shape itself is too long for the record; that it changed, and how many points it has, is enough.
    if (boundary !== undefined) changes.push({ field: "boundary", from: size(old.boundary), to: size(next.boundary) });
    await audit(staff, "area_edit", `area:${slug}`, { changes }, run);
    return run<{ slug: string }>("select slug from projects where node = $1 and published and tier <> 'held'", [slug]);
  });
  // The area's name and whether it is public show on every project in it.
  await refresh([{ slugs: projects.map((p) => p.slug), nodes: [slug], open: true }]);
}

function middle(b: Boundary): { lat: number; lon: number } {
  const points = (b.type === "Polygon" ? b.coordinates.flat(1) : b.coordinates.flat(2)) as number[][];
  const half = (i: 0 | 1) => {
    const [low, high] = points.reduce(([a, z], p) => [Math.min(a, p[i]), Math.max(z, p[i])], [Infinity, -Infinity]);
    return Number(((low + high) / 2).toFixed(6));
  };
  return { lon: half(0), lat: half(1) };
}

const size = (b: Boundary | null) => (b ? `${b.coordinates.flat(b.type === "Polygon" ? 1 : 2).length} points` : null);

/** Projects whose checked pin and area disagree with this boundary, for staff to look at. Nothing is moved by itself. */
export async function misfiled(area: Area): Promise<{ slug: string; name: string; inside: boolean }[]> {
  if (!area.boundary || area.boundary_status !== "confirmed") return [];
  const rows = await q<{ slug: string; name: string; node: string | null; lat: number; lon: number }>(
    `select p.slug, coalesce(s.name, r.name, p.slug) as name, p.node, p.lat, p.lon from projects p
     left join project_staff s on s.project_id = p.id left join project_register r on r.project_id = p.id
     where p.position_checked and p.lat is not null order by p.slug`,
  );
  return rows.map((p) => ({ slug: p.slug, name: p.name, filed: p.node === area.slug, inside: inBoundary(p, area.boundary!) }))
    .filter((p) => p.filed !== p.inside).map(({ slug, name, inside }) => ({ slug, name, inside }));
}
