import type { Point, Rect, Side, Unit } from "./types";

/** Plan geometry shared by the data files and the 3D engine. No three.js in here. */

const inside = (r: Rect, x: number, z: number) => x > r[0] && x < r[2] && z > r[1] && z < r[3];

/** Cuts the plane along every edge of `rects`, sorts each cell with `sort`, and joins neighbours that got the same answer. */
export function cells(rects: Rect[], sort: (x: number, z: number) => string | null): { key: string; at: Rect }[] {
  const line = (a: number, b: number) => [...new Set(rects.flatMap((r) => [r[a], r[b]]).map((v) => Math.round(v * 1000) / 1000))].sort((p, q) => p - q);
  const xs = line(0, 2);
  const zs = line(1, 3);
  const done: { key: string; at: Rect }[] = [];
  let open: { key: string; at: Rect }[] = [];
  for (let j = 0; j + 1 < zs.length; j++) {
    const row: { key: string; at: Rect }[] = [];
    for (let i = 0; i + 1 < xs.length; i++) {
      const key = sort((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2);
      if (!key) continue;
      const last = row.at(-1);
      if (last && last.key === key && last.at[2] === xs[i]) last.at = [last.at[0], zs[j], xs[i + 1], zs[j + 1]];
      else row.push({ key, at: [xs[i], zs[j], xs[i + 1], zs[j + 1]] });
    }
    open = row.map((c) => {
      const above = open.find((o) => o.key === c.key && o.at[0] === c.at[0] && o.at[2] === c.at[2]);
      if (!above) {
        done.push(c);
        return c;
      }
      above.at = [above.at[0], above.at[1], above.at[2], c.at[3]];
      return above;
    });
  }
  return done;
}

/** `solid` with `holes` taken out. */
export function subtract(solid: Rect[], holes: Rect[]): Rect[] {
  return cells([...solid, ...holes], (x, z) => (solid.some((r) => inside(r, x, z)) && !holes.some((r) => inside(r, x, z)) ? "s" : null)).map((c) => c.at);
}

export interface WallPiece { at: Rect; y0: number; y1: number }

export const HEAD = 2.1;

/** A unit's walls as blocks, with its doors and windows cut out of them. */
export function wallPieces(unit: Pick<Unit, "walls" | "openings">, ceiling: number): WallPiece[] {
  const { walls, openings } = unit;
  return cells([...walls, ...openings.map((o) => o.at)], (x, z) => {
    if (!walls.some((r) => inside(r, x, z))) return null;
    const hole = openings.findIndex((o) => inside(o.at, x, z));
    return hole < 0 ? "wall" : String(hole);
  }).flatMap(({ key, at }) => {
    if (key === "wall") return [{ at, y0: 0, y1: ceiling }];
    const o = openings[Number(key)];
    const over = { at, y0: o.head ?? HEAD, y1: ceiling };
    return o.sill ? [{ at, y0: 0, y1: o.sill }, over] : [over];
  });
}

/** Shortest way through a unit's path from one of its points to another, as the names of the points on the way. */
export function route(path: Unit["path"], from: string, to: string): string[] {
  const best = new Map<string, { d: number; via: string | null }>([[from, { d: 0, via: null }]]);
  const todo = new Set([from]);
  while (todo.size) {
    const here = [...todo].reduce((a, b) => (best.get(a)!.d <= best.get(b)!.d ? a : b));
    todo.delete(here);
    if (here === to) break;
    for (const [a, b] of path.links) {
      const next = a === here ? b : b === here ? a : null;
      if (!next) continue;
      const [p, q] = [path.points[here], path.points[next]];
      const d = best.get(here)!.d + Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < (best.get(next)?.d ?? Infinity)) {
        best.set(next, { d, via: here });
        todo.add(next);
      }
    }
  }
  const way: string[] = [];
  for (let at: string | null = best.has(to) ? to : null; at; at = best.get(at)!.via) way.unshift(at);
  return way;
}

const OPPOSITE: Record<Side, Side> = { n: "s", s: "n", e: "w", w: "e" };
const turnPoint = ([x, z]: Point): Point => [-x, -z];
export const turnRect = ([a, b, c, d]: Rect): Rect => [-c, -d, -a, -b];
export const mirrorRect = ([a, b, c, d]: Rect): Rect => [-c, b, -a, d];
export const shift = ([a, b, c, d]: Rect, [x, z]: Point): Rect => [a + x, b + z, c + x, d + z];

/** The same unit turned half way round, for a flat that repeats across the building. */
export function turned(unit: Unit): Unit {
  return {
    rooms: unit.rooms.map((r) => ({ ...r, rects: r.rects.map(turnRect), look: turnPoint(r.look) })),
    walls: unit.walls.map(turnRect),
    openings: unit.openings.map((o) => ({ ...o, at: turnRect(o.at), ...(o.leaf && { leaf: turnRect(o.leaf) }) })),
    furniture: unit.furniture.map((f) => ({ ...f, at: turnRect(f.at), ...(f.back && { back: OPPOSITE[f.back] }) })),
    path: { points: Object.fromEntries(Object.entries(unit.path.points).map(([k, p]) => [k, turnPoint(p)])), links: unit.path.links },
  };
}
