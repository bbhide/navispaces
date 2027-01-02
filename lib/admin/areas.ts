import { z } from "zod";
import { audit } from "@/lib/audit";
import { q, tx } from "@/lib/db";
import { inBoundary } from "@/lib/geo";
import { lockCatalogue } from "@/lib/import/assess";
import { filedNode, type TrustCode } from "@/lib/import/rules";
import type { Staff } from "@/lib/staff";
import type { Boundary, NodeInfo } from "@/lib/types";
import { number, required, slugify, text } from "./fields";
import { overlaps, readBoundary } from "./geojson";
import { Refusal } from "./http";
import { reassess, refresh, type FieldChange, type Touched } from "./save";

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

export const newAreaBody = z.object({
  name: required("The name", 60),
  slug: text("The address", 60).optional(),
  lat: number("Latitude", 18.75, 19.35, false).refine((v) => v !== null, "Click the map to set the centre."),
  lon: number("Longitude", 72.8, 73.35, false).refine((v) => v !== null, "Click the map to set the centre."),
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

/** Adds an area: not public, and with no outline yet. Its address cannot be changed later, so it is refused if it is odd. */
export async function createArea(staff: Pick<Staff, "email">, b: z.output<typeof newAreaBody>): Promise<{ slug: string }> {
  const slug = b.slug ?? slugify(b.name);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new Refusal("The address can hold small letters, digits and single hyphens.");
  // /navi-mumbai/near/... is the station pages.
  if (slug === "near") throw new Refusal("That address is used by another part of the site.");
  await tx(async (run) => {
    const [taken] = await run<{ slug: string }>("select slug from nodes where slug = $1 or lower(name) = lower($2)", [slug, b.name]);
    if (taken) throw new Refusal(`There is already an area with that name or address: ${taken.slug}.`, 409);
    await run("insert into nodes (slug, name, lat, lon) values ($1, $2, $3, $4)", [slug, b.name, b.lat, b.lon]);
    await audit(staff, "area_add", `area:${slug}`, { name: b.name, lat: b.lat, lon: b.lon }, run);
  });
  await refresh([]);
  return { slug };
}

export interface AreaSaved {
  /** Things worth a second look. They did not stop the save. */
  warnings: string[];
  /** Positions in this area now ready to accept together. Null when the outline was not part of the save. */
  trusted: number | null;
}

/**
 * Saves the parts given. Saving an outline confirms it, and in the same transaction works out again which positions
 * are trusted, so the review queue never shows an answer from an older outline.
 */
export async function saveArea(staff: Pick<Staff, "email">, slug: string, b: z.output<typeof areaBody>): Promise<AreaSaved> {
  let boundary: Boundary | null | undefined;
  if (b.boundary !== undefined) {
    try {
      boundary = b.boundary.trim() ? readBoundary(b.boundary) : null;
    } catch (e) {
      throw new Refusal((e as Error).message);
    }
  }
  const out = await tx(async (run) => {
    // Before the area's row: an import holds this lock while it files projects under areas. The order is lockCatalogue's.
    if (boundary !== undefined) await lockCatalogue(run);
    const [old] = await run<Area>(`${AREA} where slug = $1 for no key update`, [slug]);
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
        // Also when it was removed, so that the outline from the file does not come back (lib/import/areas.ts).
        redrawn ? `staff:${staff.email}` : old.boundary_source,
        old.centre_approximate && !moved && !boundary,
      ],
    );
    const changes: FieldChange[] = (["name", "lat", "lon", "published"] as const)
      .filter((k) => old[k] !== next[k]).map((k) => ({ field: k, from: old[k], to: next[k] }));
    const shows = changes.length > 0; // the outline itself is on no public page
    // The shape itself is too long for the record; that it changed, and how many points it has, is enough.
    if (boundary !== undefined) changes.push({ field: "boundary", from: size(old.boundary), to: size(next.boundary) });

    const saved: AreaSaved = { warnings: [], trusted: null };
    let reassessed: number[] = [];
    const touched: Touched[] = [];
    if (boundary !== undefined) {
      const again = await reassess(run, staff);
      reassessed = again.ids;
      touched.push(...again.touched);
      const [{ n }] = await run<{ n: number }>("select count(*)::int as n from position_reviews where state = 'trusted' and node = $1", [slug]);
      saved.trusted = n;
      if (boundary) {
        const others = await run<{ name: string; boundary: Boundary }>("select name, boundary from nodes where slug <> $1 and boundary is not null and boundary_status = 'confirmed'", [slug]);
        saved.warnings = others.filter((o) => overlaps(boundary, o.boundary)).map((o) => `It overlaps the outline of ${o.name}. A pin in both goes to the smaller area.`);
      }
    }
    await audit(staff, "area_edit", `area:${slug}`, { changes, ...(boundary !== undefined && { reassessed: reassessed.length }) }, run);
    // The area's name and whether it is public show on every project in it.
    const pages = await run<{ slug: string }>("select slug from projects where published and node = $1 and tier <> 'held'", [slug]);
    touched.push({ slugs: pages.map((p) => p.slug), nodes: [slug], open: true, visible: shows && (old.published || next.published) });
    return { saved, touched };
  });
  await refresh(out.touched);
  return out.saved;
}

/** One project's imported position, for the area map. `u`: could be trusted inside an outline; `x`: could not; `c`: staff checked it. */
export interface Dot { lat: number; lon: number; kind: "u" | "x" | "c"; here: boolean }
/** Everything about a position except where the outlines are. */
const BY_OUTLINE: ReadonlySet<TrustCode | null> = new Set([null, "outside", "draft-boundary"]);

/**
 * Every imported position, with `here` true for those whose filing names this area. All are sent, not only this
 * area's, because an outline can take in places filed under other names. `unplaced` counts this area's with no point at all.
 */
export async function areaDots(slug: string): Promise<{ dots: Dot[]; unplaced: number }> {
  const [nodes, rows] = await Promise.all([
    q<{ slug: string }>("select slug from nodes"),
    q<{ lat: number | null; lon: number | null; checked: boolean; code: TrustCode | null; state: string; locality: string | null }>(
      // Where the rules refuse to give a point, as for a pincode's centre, the filing may still hold one to show.
      `select case when p.position_checked then p.lat else coalesce(v.lat, (f.facts ->> 'lat')::float8) end as lat,
         case when p.position_checked then p.lon else coalesce(v.lon, (f.facts ->> 'lng')::float8) end as lon,
         p.position_checked as checked, v.code, v.state, f.facts ->> 'locality' as locality
       from position_reviews v join projects p on p.id = v.project_id
       left join lateral (select id from phases where project_id = p.id order by sort, id limit 1) h on true
       left join register_filings f on f.phase_id = h.id`,
    ),
  ]);
  const known = new Set(nodes.map((n) => n.slug));
  const dots: Dot[] = [];
  let unplaced = 0;
  for (const r of rows) {
    const here = filedNode(r.locality, known) === slug;
    if (r.lat === null || r.lon === null) unplaced += Number(here);
    else dots.push({ lat: r.lat, lon: r.lon, here, kind: r.checked ? "c" : BY_OUTLINE.has(r.code) && r.state !== "rejected" ? "u" : "x" });
  }
  return { dots, unplaced };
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

/**
 * Confirms every outline that is still a draft, in one go, for someone who has looked at them all on one map
 * (/admin/areas/map). The same as saving each: positions are worked out again in the same transaction.
 */
export async function confirmDrafts(staff: Pick<Staff, "email">): Promise<{ confirmed: string[]; trusted: number }> {
  const out = await tx(async (run) => {
    await lockCatalogue(run);
    const drafts = await run<Area>(`${AREA} where boundary is not null and boundary_status = 'draft' order by slug for no key update`);
    if (!drafts.length) throw new Refusal("No outline is waiting to be confirmed.");
    for (const a of drafts) {
      // As when one is saved: a centre that was only a guess gives way to the middle of the outline.
      const at = a.centre_approximate ? middle(a.boundary!) : a;
      await run("update nodes set boundary_status = 'confirmed', lat = $2, lon = $3, centre_approximate = false where slug = $1", [a.slug, at.lat, at.lon]);
    }
    const again = await reassess(run, staff);
    const [{ n }] = await run<{ n: number }>("select count(*)::int as n from position_reviews where state = 'trusted'");
    const confirmed = drafts.map((a) => a.slug);
    await audit(staff, "areas_confirm", null, { confirmed, reassessed: again.ids.length }, run);
    return { confirmed, trusted: n, touched: again.touched };
  });
  await refresh(out.touched);
  return { confirmed: out.confirmed, trusted: out.trusted };
}
