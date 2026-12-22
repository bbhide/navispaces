import projectsJson from "@/data/projects.json";
import placesJson from "@/data/places.json";
import trendJson from "@/data/locality-trend.json";
import { km } from "./geo";
import type { Card, NearPlace, NodeKey, Place, Project } from "./types";

/**
 * The catalogue. In the prototype it is read from files in /data.
 * In the build these functions become cached database reads; nothing that calls them changes.
 */
const PROJECTS = projectsJson as Project[];
const PLACES = placesJson as Place[];

export const NODES: Record<NodeKey, { name: string; lat: number; lon: number }> = {
  panvel: { name: "Panvel", lat: 18.9945, lon: 73.114 },
  kharghar: { name: "Kharghar", lat: 19.047, lon: 73.071 },
  ulwe: { name: "Ulwe", lat: 18.975, lon: 73.026 },
};
export const NODE_KEYS = Object.keys(NODES) as NodeKey[];

export const LANDMARKS = {
  airport: { name: "Navi Mumbai International Airport", lat: 18.99139, lon: 73.06463 },
  setu: { name: "Atal Setu, Ulwe end", lat: 18.953, lon: 73.0167 },
};

export function allProjects(): Project[] {
  return PROJECTS;
}

export function getProject(slug: string): Project | undefined {
  return PROJECTS.find((p) => p.slug === slug);
}

export function projectName(slug: string | null | undefined): string | null {
  return slug ? (getProject(slug)?.name ?? null) : null;
}

function nearest(p: { lat: number; lon: number }, kind: Place["kind"], count: number): NearPlace[] {
  // Stations on lines without suburban trains are left out: nobody commutes from them.
  return PLACES.filter((x) => x.kind === kind && x.line !== "other")
    .map((x) => ({ ...x, km: km(p, x) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, count);
}

export function nearby(p: Project) {
  return {
    stations: nearest(p, "station", 3),
    schools: nearest(p, "school", 3),
    schoolsWithin2km: PLACES.filter((x) => x.kind === "school" && km(p, x) <= 2).length,
    hospitals: nearest(p, "hospital", 3),
    colleges: nearest(p, "college", 2),
    malls: nearest(p, "mall", 2),
    airportKm: km(p, LANDMARKS.airport),
    setuKm: km(p, LANDMARKS.setu),
  };
}

export function toCard(p: Project): Card {
  const st = nearest(p, "station", 1)[0];
  const prices = p.configs.map((c) => c.price);
  return {
    slug: p.slug,
    name: p.name,
    developer: p.developer,
    node: p.node,
    nodeName: NODES[p.node].name,
    lat: p.lat,
    lon: p.lon,
    status: p.status,
    possession: p.possession,
    towers: p.towers,
    floors: p.floors,
    bhks: [...new Set(p.configs.map((c) => c.bhk))],
    priceMin: Math.min(...prices),
    priceMax: Math.max(...prices),
    ratePerSqft: p.ratePerSqft,
    station: st ? { name: st.name, km: st.km, mode: st.mode } : null,
    lastChecked: p.lastChecked,
    tour3d: p.tour3d,
  };
}

export function allCards(): Card[] {
  return PROJECTS.map(toCard);
}

export function localityTrend(node: NodeKey) {
  return { label: trendJson.label, points: trendJson.nodes[node] };
}
