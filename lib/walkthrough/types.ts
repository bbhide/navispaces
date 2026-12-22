/**
 * What a walkthrough is made of. A project is one data file of this shape under data/walkthroughs/.
 *
 * Flats and floors are in metres, x to the east and z to the south, so north is up the page as the floor plans draw it.
 * The site is in the units of its master plan; `site.scale` says how many make a metre and `site.north` where north points.
 */
export type Rect = readonly [x0: number, z0: number, x1: number, z1: number];
export type Point = readonly [x: number, z: number];
export type Side = "n" | "e" | "s" | "w";

export type Finish = "tile" | "wet" | "utility" | "kitchen";

export interface Room {
  id: string;
  name: string;
  /** For labels drawn on the model, where space is short. */
  short: string;
  /** Exactly as printed on the plan. */
  metres: string;
  feet: string;
  finish: Finish;
  /** The first rectangle has the printed size. Any others are door lobbies and wardrobe recesses that belong to the room. */
  rects: Rect[];
  /** Where the tour stands in this room, as a key of the flat's path, and the point it looks at. */
  stop: string;
  look: Point;
}

export interface Opening {
  kind: "door" | "slide" | "gap" | "window";
  /** The hole. It must cover the full thickness of the wall it is cut from. */
  at: Rect;
  /** The door leaf, normally standing open the way the plan draws it. */
  leaf?: Rect;
  sill?: number;
  head?: number;
}

export type FurnitureKind =
  | "rug" | "sofa" | "armchair" | "table" | "side" | "media" | "dining" | "chair" | "desk" | "bed" | "wardrobe"
  | "counter" | "hob" | "sink" | "fridge" | "washer" | "basin" | "wc" | "screen";

export interface Furniture {
  kind: FurnitureKind;
  at: Rect;
  /** The side its back, or a bed's head, is against. */
  back?: Side;
  /** Dining tables: chairs along each long side. */
  seats?: number;
}

export interface Unit {
  /** In the order the tour visits them. */
  rooms: Room[];
  walls: Rect[];
  openings: Opening[];
  furniture: Furniture[];
  /** Points the tour may walk through, and which of them are joined by a clear straight line. */
  path: { points: Record<string, Point>; links: [string, string][] };
}

export interface FloorFlat {
  no: number;
  type: string;
  /** A flat that can be walked through, and where its own origin sits on the floor. */
  unit?: Unit;
  /** A furnished, lit version of this flat: a self-contained page under public/, shown at /walkthrough/<project>/<slug>. */
  tour?: { slug: string; file: string; /** One sentence each, shown while the page loads. From the developer's documents or the model itself. */ facts: string[] };
  origin: Point;
  /** What to draw on the floor: solid blocks, with the rooms and door gaps taken out of them. */
  solid: Rect[];
  rooms: Rect[];
  gaps: Rect[];
}

export interface FloorPart {
  kind: "passage" | "stairs" | "lift" | "shaft";
  name: string;
  at: Rect;
}

export interface Poly {
  points: Point[];
  holes?: Point[][];
}

export interface SiteItem {
  id: string;
  /** The number in the master plan's legend. */
  no?: number;
  name: string;
  level: "deck" | "ground";
  tone: Tone;
  shapes: Poly[];
  /** Metres it stands above its level. Flat if left out. */
  height?: number;
}
export type Tone = "water" | "lawn" | "planting" | "paving" | "wood" | "play" | "court" | "road" | "roof" | "room";

export interface Wing {
  id: string;
  name: string;
  /** Said when the wing is picked. */
  note: string;
  enter: boolean;
  shape: Poly;
}

export interface Walkthrough {
  slug: string;
  name: string;
  place: string;
  /** Whose page this is not. */
  owner: string;
  facts: { label: string; value: string }[];
  price: { value: string; note: string };
  notes: string[];
  sources: { name: string; url: string }[];
  site: {
    scale: number;
    /** Direction on the master plan that is north. */
    north: "left" | "up";
    storeys: number;
    storeyHeight: number;
    deckHeight: number;
    ground: Poly;
    podium: Poly;
    paths: { level: "deck" | "ground"; tone: Tone; shape: Poly }[];
    wings: Wing[];
    items: SiteItem[];
    /** Rows of trees: a line, the gap between trees and their size, in plan units. */
    trees: { level: "deck" | "ground"; line: Point[]; gap: number; radius: number }[];
  };
  floor: {
    wing: string;
    title: string;
    note: string;
    flats: FloorFlat[];
    parts: FloorPart[];
  };
  ceiling: number;
}

export interface ViewState {
  level: "site" | "floor" | "flat";
  siteLevel: "deck" | "ground";
  item: string | null;
  wing: string | null;
  flat: number | null;
  view: "walk" | "dollhouse" | "plan";
  room: string;
}
