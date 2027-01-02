export type Status = "under-construction" | "ready" | "new-launch";
/** full: mandate and cost sheet. register: MahaRERA facts only, no asking prices. held: no page. */
export type Tier = "full" | "register" | "held";

/** An area such as Panvel. Rows in the `nodes` table; its slug is what `Project.node` holds. */
export interface NodeInfo {
  slug: string;
  name: string;
  lat: number;
  lon: number;
  boundary: Boundary | null;
  published: boolean;
}
export type Boundary =
  | { type: "Polygon"; coordinates: number[][][] }
  | { type: "MultiPolygon"; coordinates: number[][][][] };

/** A flat on sale, with the asking price staff entered. */
export interface Config {
  bhk: number;
  carpet: number; // sq ft, carpet area
  price: number; // ₹, base agreement value on a low floor
  rent: number; // ₹ per month, expected. 0 = not known
}

/** One MahaRERA registration. */
export interface Phase {
  id: number;
  name: string | null;
  reraNo: string | null;
  qrUrl: string | null;
  promoter: string | null;
  registeredOn: string | null; // YYYY-MM-DD
  possession: string | null; // YYYY-MM-DD
  /** Every possession date filed, oldest first. */
  possessionHistory: { date: string; recordedOn: string | null }[];
  towers: number | null;
  floors: number | null;
  units: number | null;
  sold: number | null;
  progressPct: number | null;
  readOn: string | null; // YYYY-MM-DD
  /** The unit mix as filed. */
  unitMix: { bhk: number; carpet: number; units: number | null; sold: number | null }[];
}

export interface Media {
  id: number;
  kind: "photo" | "render" | "plan" | "brochure" | "video";
  url: string;
  alt: string;
  permission: string | null;
  /** Whose picture it is, and the page it was taken from. Both are set on pictures from a developer's own site. */
  credit: string | null;
  source_url: string | null;
  /** Taken down: hidden whatever else is on file. */
  withdrawn: boolean;
  width: number | null;
  height: number | null;
}

/** The merged read model: staff's value where there is one, else the register's. */
export interface Project {
  id: number;
  slug: string;
  name: string;
  /** The brand buyers know. "" when only the registered promoter is known: see credit() in lib/publish.ts. */
  developer: string;
  node: string;
  nodeName: string;
  tier: Tier;
  lat: number;
  lon: number;
  status: Status;
  possession: string; // YYYY-MM, "" = not known
  towers: number; // 0 = not known, here and in the two below
  floors: number;
  units: number;
  ratePerSqft: number | null; // asking. Null on a Register page
  configs: Config[]; // empty on a Register page. Check hasCosts() before working out an all-in cost
  // Null is not known, which is not the same as 0. hasCosts() is false while any of the four is.
  floorRise: number | null; // ₹ per sq ft per floor
  floorRiseFrom: number;
  parking: number | null;
  otherCharges: number | null;
  maintenancePerSqft: number | null;
  amenities: string[];
  description: string | null;
  /** The developer's own page for the project, https only. */
  website: string | null;
  /** The first phase's number. A project with several lists them in `phases`. */
  reraNo: string;
  phases: Phase[];
  priceHistory: { date: string; rate: number }[]; // asking, date is YYYY-MM
  registeredPrices: { quarter: string; rate: number; sales: number }[]; // what buyers paid. quarter is its first day
  media: Media[];
  priceSource: string;
  /** YYYY-MM-DD. The day a person checked the prices, or on a Register page the day MahaRERA was read. */
  lastChecked: string;
  /** 30 days or more since lastChecked. At 45 the page is hidden. */
  stale: boolean;
  recordUrl: string | null; // RERA Inspector's page
  sample: boolean;
  updatedAt: string; // ISO time
  /** The builder pays for the 3D building explorer on this listing. */
  tour3d?: boolean;
}

export interface Place {
  name: string;
  kind: "station" | "school" | "college" | "hospital" | "mall";
  lat: number;
  lon: number;
  mode?: "rail" | "metro";
  /** Which line a station is on. "other" covers long-distance and goods lines without suburban trains. */
  line?: "harbour" | "uran" | "metro1" | "other";
}

export interface NearPlace {
  name: string;
  kind: Place["kind"];
  mode?: Place["mode"];
  line?: Place["line"];
  km: number;
  lat: number;
  lon: number;
}

/** The light shape sent to the browser for lists and the map. /api/pins sends one of these per public project. */
export interface Card {
  slug: string;
  name: string;
  developer: string; // "" when no brand is known
  /** The companies that filed with MahaRERA, only when there is no developer. Show it as "Promoter: ...". */
  promoter?: string | null;
  node: string;
  nodeName: string;
  tier: Tier;
  lat: number;
  lon: number;
  status: Status;
  possession: string; // YYYY-MM, "" = not known
  towers: number;
  floors: number;
  bhks: number[];
  priceMin: number | null; // null when there is no asking price
  priceMax: number | null;
  ratePerSqft: number | null;
  station: { name: string; km: number; mode?: string } | null;
  lastChecked: string;
  tour3d?: boolean;
}
