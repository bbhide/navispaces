import type { Boundary } from "./types";

export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371;
  const p = Math.PI / 180;
  const x =
    Math.sin(((b.lat - a.lat) * p) / 2) ** 2 +
    Math.cos(a.lat * p) * Math.cos(b.lat * p) * Math.sin(((b.lon - a.lon) * p) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Square tower footprints laid out in a row, as GeoJSON polygons. Used for the 3D view. */
export function towerFootprints(lat: number, lon: number, towers: number, side = 38, gap = 22) {
  const dLat = 1 / 111320;
  const dLon = 1 / (111320 * Math.cos((lat * Math.PI) / 180));
  const total = towers * side + (towers - 1) * gap;
  const out: number[][][][] = [];
  for (let i = 0; i < towers; i++) {
    const x0 = -total / 2 + i * (side + gap);
    const y0 = (i % 2 === 0 ? -1 : 1) * 10 - side / 2;
    const ring = [
      [x0, y0],
      [x0 + side, y0],
      [x0 + side, y0 + side],
      [x0, y0 + side],
      [x0, y0],
    ].map(([x, y]) => [lon + x * dLon, lat + y * dLat]);
    out.push([ring]);
  }
  return out;
}

type Point = { lat: number; lon: number };

/** Even-odd rule: a point is inside a ring if a line from it to the east crosses the ring an odd number of times. */
function inRing(p: Point, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Whether a point is inside a GeoJSON Polygon or MultiPolygon. The first ring is the outline; the rest are holes. */
export function inBoundary(p: Point, b: Boundary): boolean {
  const polygons = b.type === "Polygon" ? [b.coordinates] : b.coordinates;
  return polygons.some(([outline, ...holes]) => outline !== undefined && inRing(p, outline) && !holes.some((h) => inRing(p, h)));
}
