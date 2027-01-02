import { inBoundary } from "@/lib/geo";
import type { Boundary } from "@/lib/types";

/** Used by the area page while an outline is drawn and by the server for the save, so both say the same thing. */

/** Airoli to Uran and Panvel, with room around them. Also catches latitude and longitude the wrong way round. */
export const REGION = { west: 72.8, south: 18.75, east: 73.35, north: 19.35 };
const inRegion = ([lon, lat]: number[]) => lon > REGION.west && lon < REGION.east && lat > REGION.south && lat < REGION.north;
const MAX_POINTS = 20_000;
/** Kharghar, the largest node, is well under this. Anything larger would trust pins that belong to its neighbours. */
export const MAX_KM2 = 60;
const MIN_KM2 = 0.05;

/** Refused only for its size, which the area page then shows. */
export class OverLimit extends Error {
  readonly km2: number;

  constructor(km2: number) {
    super(`This outline cannot be saved. It covers about ${Math.ceil(km2)} sq km, and the limit for one area is ${MAX_KM2}.`);
    this.km2 = km2;
  }
}

function geometry(v: unknown): unknown {
  const o = v as { type?: string; geometry?: unknown; features?: unknown[] } | null;
  if (o?.type === "Feature") return o.geometry;
  if (o?.type === "FeatureCollection" && Array.isArray(o.features)) {
    if (o.features.length !== 1) throw new Error(`The file has ${o.features.length} shapes. It must have one.`);
    return geometry(o.features[0]);
  }
  return v;
}

/**
 * The boundary in this text, or an Error saying what is wrong with it. Takes a bare shape, a Feature, or a file with
 * one Feature. The shape must be in the region, of a believable size, and must not cross itself.
 */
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
      if (!Array.isArray(ring)) throw new Error("The shape is empty.");
      if ((points += ring.length) > MAX_POINTS) throw new Error(`The shape has more than ${MAX_POINTS.toLocaleString("en-IN")} points. Simplify it first.`);
      const out = ring.map((p) => {
        if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new Error("Every point must be [longitude, latitude].");
        if (!inRegion(p)) throw new Error(`The point ${p[0]}, ${p[1]} is not near Navi Mumbai. Points must be longitude first, then latitude.`);
        return [p[0], p[1]] as number[];
      });
      const [first, last] = [out[0], out[out.length - 1]];
      if (!first || first[0] !== last[0] || first[1] !== last[1]) throw new Error("Each ring of the shape must end where it starts.");
      const distinct = out.filter((p, i) => i === 0 || p[0] !== out[i - 1][0] || p[1] !== out[i - 1][1]);
      if (distinct.length < 5) throw new Error("The outline needs at least four points.");
      return distinct;
    });
  });
  const b: Boundary = g.type === "Polygon" ? { type: "Polygon", coordinates: clean[0] } : { type: "MultiPolygon", coordinates: clean };
  if (crossesItself(clean.flat())) throw new Error("The outline crosses itself. Move or remove the points where it does.");
  const km2 = areaKm2(b);
  if (km2 > MAX_KM2) throw new OverLimit(km2);
  if (km2 < MIN_KM2) throw new Error("The outline is too small to be an area.");
  return b;
}

const polygonsOf = (b: Boundary) => (b.type === "Polygon" ? [b.coordinates] : b.coordinates);

export function areaKm2(b: Boundary): number {
  const ring = (r: number[][]) => {
    const kx = 111.32 * Math.cos((r[0][1] * Math.PI) / 180), ky = 110.6;
    let sum = 0;
    // Measured from the ring's first point, so the small numbers keep their digits.
    const at = (p: number[]) => [(p[0] - r[0][0]) * kx, (p[1] - r[0][1]) * ky];
    for (let i = 1; i < r.length; i++) {
      const [ax, ay] = at(r[i - 1]), [bx, by] = at(r[i]);
      sum += ax * by - bx * ay;
    }
    return Math.abs(sum) / 2;
  };
  return polygonsOf(b).reduce((n, [outer, ...holes]) => n + ring(outer) - holes.reduce((h, r) => h + ring(r), 0), 0);
}

interface Segment { a: number[]; b: number[]; ring: number; i: number; of: number; low: number; high: number }
const segments = (rings: number[][][]): Segment[] =>
  rings.flatMap((r, ring) => r.slice(1).map((b, i) => ({ a: r[i], b, ring, i, of: r.length - 1, low: Math.min(r[i][0], b[0]), high: Math.max(r[i][0], b[0]) })));

/** Which side of the line a-b the point c is on: 1, -1, or 0 when it is on the line. */
const side = (a: number[], b: number[], c: number[]) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
const between = (a: number[], b: number[], c: number[]) =>
  c[0] >= Math.min(a[0], b[0]) && c[0] <= Math.max(a[0], b[0]) && c[1] >= Math.min(a[1], b[1]) && c[1] <= Math.max(a[1], b[1]);

/** "cross" when each passes through the other, "touch" when they only meet. */
function meet(s: Segment, t: Segment): "cross" | "touch" | null {
  const [a, b, c, d] = [side(s.a, s.b, t.a), side(s.a, s.b, t.b), side(t.a, t.b, s.a), side(t.a, t.b, s.b)];
  if (a * b < 0 && c * d < 0) return "cross";
  return (a === 0 && between(s.a, s.b, t.a)) || (b === 0 && between(s.a, s.b, t.b)) || (c === 0 && between(t.a, t.b, s.a)) || (d === 0 && between(t.a, t.b, s.b))
    ? "touch" : null;
}

/** Whether `found` holds for any two segments that share some longitude. Sorted, so a long outline stays quick. */
function anyPair(all: Segment[], found: (s: Segment, t: Segment) => boolean): boolean {
  const sorted = [...all].sort((s, t) => s.low - t.low);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j].low <= sorted[i].high; j++) if (found(sorted[i], sorted[j])) return true;
  }
  return false;
}

function crossesItself(rings: number[][][]): boolean {
  return anyPair(segments(rings), (s, t) => {
    const how = meet(s, t);
    if (!how) return false;
    // A hole may touch its outline at a point.
    if (s.ring !== t.ring) return how === "cross";
    const [first, next] = (s.i + 1) % s.of === t.i ? [s, t] : (t.i + 1) % t.of === s.i ? [t, s] : [null, null];
    if (!first) return true;
    // Neighbours share a point. They must not also run back over each other.
    return side(first.a, first.b, next.b) === 0 && (between(first.a, first.b, next.b) || between(next.a, next.b, first.a));
  });
}

/** Whether two shapes share ground. Outlines that only touch along an edge may count, so this is for a warning. */
export function overlaps(a: Boundary, b: Boundary): boolean {
  const [pa, pb] = [polygonsOf(a), polygonsOf(b)];
  const inside = (polygons: number[][][][], other: Boundary) => polygons.some(([outer]) => outer.some(([lon, lat]) => inBoundary({ lat, lon }, other)));
  if (inside(pa, b) || inside(pb, a)) return true;
  const [first, second] = [segments(pa.flat()), segments(pb.flat())];
  const mine = new Set(first);
  return anyPair([...first, ...second], (s, t) => mine.has(s) !== mine.has(t) && meet(s, t) === "cross");
}

/** Where a click belongs in the outline: in the side it is on, given by `near`, or else at the end. */
export function addPoint(points: number[][], p: number[], near: number | null): number[][] {
  return near === null ? [...points, p] : [...points.slice(0, near + 1), p, ...points.slice(near + 1)];
}

/** The points of an outline simple enough to edit by hand, without the repeated last one. Null for any other shape. */
export function editable(b: Boundary | null): number[][] | null {
  const [polygon, ...more] = b ? polygonsOf(b) : [];
  if (!polygon || more.length || polygon.length !== 1 || polygon[0].length > 201) return null;
  return polygon[0].slice(0, -1);
}

export const outlineOf = (points: number[][]): Boundary => ({ type: "Polygon", coordinates: [[...points, points[0]]] });
