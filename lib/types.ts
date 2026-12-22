export type NodeKey = "panvel" | "kharghar" | "ulwe";
export type Status = "under-construction" | "ready" | "new-launch";

export interface Config {
  bhk: number;
  carpet: number; // sq ft, carpet area
  price: number; // ₹, base agreement value on a low floor
  rent: number; // ₹ per month, expected
}

export interface Project {
  slug: string;
  name: string;
  developer: string;
  node: NodeKey;
  lat: number;
  lon: number;
  status: Status;
  possession: string; // YYYY-MM
  towers: number;
  floors: number;
  units: number;
  ratePerSqft: number;
  configs: Config[];
  floorRise: number; // ₹ per sq ft per floor
  floorRiseFrom: number;
  parking: number;
  otherCharges: number;
  maintenancePerSqft: number;
  amenities: string[];
  reraNo: string;
  priceHistory: { date: string; rate: number }[];
  priceSource: string;
  lastChecked: string; // YYYY-MM-DD
  sample: boolean;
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

/** The light shape sent to the browser for lists and the map. */
export interface Card {
  slug: string;
  name: string;
  developer: string;
  node: NodeKey;
  nodeName: string;
  lat: number;
  lon: number;
  status: Status;
  possession: string;
  towers: number;
  floors: number;
  bhks: number[];
  priceMin: number;
  priceMax: number;
  ratePerSqft: number;
  station: { name: string; km: number; mode?: string } | null;
  lastChecked: string;
  tour3d?: boolean;
}
