import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Query } from "../db";
import type { Boundary } from "../types";

interface AreaFile {
  nodes: { slug: string; name: string; sort: number; lat: number; lon: number; approximate: boolean; boundary: Boundary | null; boundary_source?: string }[];
}

/**
 * Loads data/node-boundaries.json (from scripts/fetch-node-boundaries.mjs): adds nodes that are missing, unpublished,
 * and outlines as drafts: OpenStreetMap's ("osm"), or one drawn from area centres ("draft-voronoi", from
 * scripts/draft-outlines.mjs). An outline that is confirmed, that staff entered, or that staff removed (no outline,
 * but their name as its source) is left alone.
 */
export async function loadAreas(q: Query, file = path.join(process.cwd(), "data", "node-boundaries.json")): Promise<void> {
  const { nodes }: AreaFile = JSON.parse(await readFile(/* turbopackIgnore: true */ file, "utf8"));
  await q(
    `insert into nodes (slug, name, sort, lat, lon, centre_approximate, boundary, boundary_source)
     select x.slug, x.name, x.sort, x.lat, x.lon, x.approximate, x.boundary, case when x.boundary is not null then coalesce(x.boundary_source, 'osm') end
     from jsonb_to_recordset($1::jsonb) as x(slug text, name text, sort int, lat float8, lon float8, approximate boolean, boundary jsonb, boundary_source text)
     on conflict (slug) do update set boundary = excluded.boundary, boundary_source = excluded.boundary_source
       where excluded.boundary is not null and nodes.boundary_status = 'draft' and nodes.boundary is distinct from excluded.boundary
         and coalesce(nodes.boundary_source, 'osm') in ('osm', 'draft-voronoi')`,
    // A JSON null would be stored as the value null, not as no value.
    [JSON.stringify(nodes.map((n) => ({ ...n, boundary: n.boundary ?? undefined })))],
  );
}
