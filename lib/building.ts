import { allInCost } from "./cost";
import type { Project } from "./types";

/**
 * An indicative floor plate worked out from a project's counts, in metres. Nothing here comes from drawings.
 * Kept apart from building3d.ts so the page can list flats and prices without loading the 3D library.
 */
export interface Flat {
  config: number; // index into project.configs
  bhk: number;
  carpet: number; // sq ft
  x: number; // centre, with the plate centred on 0,0
  z: number;
  w: number;
  d: number;
}

export interface Plate {
  width: number;
  depth: number;
  core: { x: number; z: number; w: number; d: number };
  flats: Flat[];
}

type PlateProject = Pick<Project, "slug" | "towers" | "floors" | "units" | "configs">;

const SQFT_PER_SQM = 10.764;
const CORRIDOR = 4;

export function flatsPerFloor(p: Pick<Project, "towers" | "floors" | "units">): number {
  return Math.max(1, Math.round(p.units / (p.towers * p.floors)));
}

/** Same project, same number, on the server and in every browser. */
function seed(text: string): number {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/**
 * Deals the project's flat types out over the floor, then sets them in two rows either side of a corridor with the
 * core in its middle. Each flat's area is in proportion to its carpet area. Every floor of every tower is the same.
 */
export function floorPlate(p: PlateProject): Plate {
  const n = flatsPerFloor(p);
  const start = seed(p.slug);
  const dealt = Array.from({ length: n }, (_, i) => (start + i) % p.configs.length);

  // Biggest first into the emptier row, so both rows end up about as deep.
  const rows: { items: number[]; area: number }[] = [{ items: [], area: 0 }, { items: [], area: 0 }];
  const cap = Math.ceil(n / 2);
  const area = (c: number) => p.configs[c].carpet / SQFT_PER_SQM;
  for (const c of dealt.sort((a, b) => area(b) - area(a) || a - b)) {
    const open = rows.filter((r) => r.items.length < cap);
    const row = open.length === 2 && open[1].area < open[0].area ? open[1] : open[0];
    row.items.push(c);
    row.area += area(c);
  }

  const width = cap * Math.sqrt((rows[0].area + rows[1].area) / (2 * cap));
  const [back, front] = rows.map((r) => r.area / width);
  const depth = back + CORRIDOR + front;
  const flats: Flat[] = [];
  rows.forEach((row, r) => {
    // Larger flats take the corners, smaller ones the middle.
    const line = [...row.items.filter((_, i) => i % 2 === 0), ...row.items.filter((_, i) => i % 2 === 1).reverse()];
    const d = r === 0 ? back : front;
    const z = r === 0 ? -depth / 2 + back / 2 : depth / 2 - front / 2;
    let x = -width / 2;
    const placed = line.map((c) => {
      const w = area(c) / d;
      const flat = { config: c, bhk: p.configs[c].bhk, carpet: p.configs[c].carpet, x: x + w / 2, z, w, d };
      x += w;
      return flat;
    });
    // Numbered clockwise in the plan: along the back, then back along the front.
    flats.push(...(r === 0 ? placed : placed.reverse()));
  });
  return { width, depth, core: { x: 0, z: -depth / 2 + back + CORRIDOR / 2, w: Math.min(7, width / 2), d: CORRIDOR - 1.4 }, flats };
}

type PriceProject = Parameters<typeof allInCost>[0] & Pick<Project, "configs">;

/** Base price plus floor rise, from the same sums as the cost calculator, before parking, duty and GST. */
export function priceOnFloor(p: PriceProject, config: number, floor: number) {
  const cost = allInCost(p, p.configs[config], { floor, parking: false, woman: false });
  return { price: cost.agreement, floorRise: cost.lines.find((l) => l.label === "Floor rise")! };
}

/** Light to dark with size, so the types also differ in lightness. Always shown with a text legend. */
export const BHK_COLOURS: Record<number, string> = { 1: "#a5d4ca", 2: "#1c7c74", 3: "#24443a" };
export const bhkColour = (bhk: number) => BHK_COLOURS[bhk] ?? "#6b5ca5";
