import type { Boundary } from "@/lib/types";

/** Used by the area form for its preview and by the server for the save, so both say the same thing. */

/** Navi Mumbai and well around it. Catches a file with latitude and longitude the wrong way round. */
const inRegion = ([lon, lat]: number[]) => lon > 72 && lon < 74 && lat > 18 && lat < 20;
const MAX_POINTS = 20_000;

function geometry(v: unknown): unknown {
  const o = v as { type?: string; geometry?: unknown; features?: unknown[] } | null;
  if (o?.type === "Feature") return o.geometry;
  if (o?.type === "FeatureCollection" && Array.isArray(o.features)) {
    if (o.features.length !== 1) throw new Error(`The file has ${o.features.length} shapes. It must have one.`);
    return geometry(o.features[0]);
  }
  return v;
}

/** The boundary in this text, or an Error saying what is wrong with it. Takes a bare shape, a Feature, or a file with one Feature. */
export function readBoundary(source: string): Boundary {
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch {
    throw new Error("That is not GeoJSON: it could not be read as JSON.");
  }
  const g = geometry(raw) as { type?: string; coordinates?: unknown } | null;
  if (g?.type !== "Polygon" && g?.type !== "MultiPolygon") throw new Error("The shape must be a Polygon or a MultiPolygon.");
  const polygons = (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as unknown;
  if (!Array.isArray(polygons) || !polygons.length) throw new Error("The shape is empty.");
  let points = 0;
  const clean = polygons.map((rings) => {
    if (!Array.isArray(rings) || !rings.length) throw new Error("The shape is empty.");
    return rings.map((ring) => {
      if (!Array.isArray(ring) || ring.length < 4) throw new Error("Each ring of the shape needs at least four points.");
      if ((points += ring.length) > MAX_POINTS) throw new Error(`The shape has more than ${MAX_POINTS.toLocaleString("en-IN")} points. Simplify it first.`);
      const out = ring.map((p) => {
        if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new Error("Every point must be [longitude, latitude].");
        if (!inRegion(p)) throw new Error(`The point ${p[0]}, ${p[1]} is not near Navi Mumbai. Points must be longitude first, then latitude.`);
        return [p[0], p[1]] as number[];
      });
      const [first, last] = [out[0], out[out.length - 1]];
      if (first[0] !== last[0] || first[1] !== last[1]) throw new Error("Each ring of the shape must end where it starts.");
      return out;
    });
  });
  return g.type === "Polygon" ? { type: "Polygon", coordinates: clean[0] } : { type: "MultiPolygon", coordinates: clean };
}
