import connectivityJson from "@/data/connectivity.json";
import placesJson from "@/data/places.json";
import { LANDMARKS } from "./catalog";
import { km } from "./geo";
import type { NodeKey, Place, Project } from "./types";

const PLACES = placesJson as Place[];
const BUILT = connectivityJson as {
  built: string;
  projects: Record<string, { roads: Record<string, number>; drives: Drive[] }>;
};

export interface Drive { to: string; name: string; km: number; min: number; via: string }
export interface Link { mode: "Rail" | "Metro" | "Road" | "Air"; name: string; detail: string; km: number }
export interface RailStep { name: string; note?: string; change?: boolean }

/** What each major road is for. Distances to them are worked out per project by scripts/make_connectivity.py. */
const ROADS: Record<string, { name: string; detail: string }> = {
  "sion-panvel": { name: "Sion-Panvel Highway", detail: "To Vashi, Chembur and Sion over the Vashi bridge" },
  expressway: { name: "Mumbai-Pune Expressway", detail: "To Lonavala and Pune, starting at Kalamboli" },
  nh48: { name: "NH48, old Mumbai-Pune highway", detail: "Through Kalamboli and Panvel" },
  "amra-marg": { name: "Amra Marg and Panvel-Uran Road", detail: "Belapur to Ulwe, the airport and the port" },
  "atal-setu": { name: "Atal Setu", detail: "Sea bridge to Sewri in South Mumbai. Distance to the nearest ramp" },
};

const LINES = {
  harbour: "Harbour line to CSMT. Change at Nerul for Thane",
  uran: "Uran line to Nerul and Belapur. Change there for CSMT or Thane",
};

/** Approximate slow-local times to CSMT. Panvel is from the timetable; the rest are worked back from it. */
const MINUTES_TO_CSMT: Record<string, number> = { Panvel: 80, Khandeshwar: 76, Mansarovar: 73, Kharghar: 70, "CBD Belapur": 66 };

/** Works in progress, as researched. Each line carries its own date because these change often. */
const UPCOMING: { name: string; status: string; nodes: NodeKey[] | "all" }[] = [
  { name: "Metro Line 2 to the airport", status: "Approved June 2026, not built", nodes: "all" },
  { name: "Panvel to Karjat suburban line", status: "About 99% built, not open, no date", nodes: ["panvel"] },
  { name: "Kharghar to Turbhe tunnel link", status: "About 42% complete", nodes: ["kharghar"] },
  { name: "Virar to Alibaug corridor", status: "Phase 1 approved, work expected from March 2027", nodes: "all" },
];
export const UPCOMING_AS_OF = "December 2026";

function nearestStation(p: { lat: number; lon: number }, lines: Place["line"][]) {
  return PLACES.filter((x) => x.kind === "station" && lines.includes(x.line))
    .map((x) => ({ ...x, km: km(p, x) }))
    .sort((a, b) => a.km - b.km)[0];
}

export function connectivity(p: Project) {
  const built = BUILT.projects[p.slug];
  const rail = nearestStation(p, ["harbour", "uran"]);
  const metro = nearestStation(p, ["metro1"]);
  const panvel = PLACES.find((x) => x.kind === "station" && x.name === "Panvel" && x.line === "harbour");

  const links: Link[] = [
    { mode: "Rail", name: `${rail.name} station`, detail: LINES[rail.line as "harbour" | "uran"], km: rail.km },
    { mode: "Metro", name: `Metro Line 1 at ${metro.name}`, detail: "Belapur to Pendhar through Kharghar and Taloja", km: metro.km },
    { mode: "Air", name: LANDMARKS.airport.name, detail: "Flights since 25 December 2025", km: km(p, LANDMARKS.airport) },
    ...Object.entries(ROADS)
      .filter(([key]) => built?.roads[key] !== undefined)
      .map(([key, r]) => ({ mode: "Road" as const, name: r.name, detail: r.detail, km: built.roads[key] })),
  ];
  if (panvel && rail.name !== "Panvel") {
    links.push({ mode: "Rail", name: "Panvel junction", detail: "Long-distance trains on the Konkan route stop here", km: km(p, panvel) });
  }
  links.sort((a, b) => a.km - b.km);

  const toCsmt: RailStep[] =
    rail.line === "uran"
      ? [
          { name: rail.name, note: "Uran line, about 50 trains a day" },
          { name: "Nerul or Belapur", note: "Change to the Harbour line. For Thane, change at Nerul", change: true },
        ]
      : [{ name: rail.name, note: "Harbour line" }, { name: "Nerul", note: "Change for Thane", change: true }];
  toCsmt.push(
    { name: "Kurla", note: "Change for the Central line: Ghatkopar, Dadar, Thane", change: true },
    { name: "Wadala Road", note: "Change for Bandra, Andheri and Goregaon", change: true },
    { name: "CSMT", note: "Fort and South Mumbai" },
  );

  return {
    links,
    drives: built?.drives ?? [],
    rail: { station: rail.name, km: rail.km, steps: toCsmt, minutes: MINUTES_TO_CSMT[rail.name] as number | undefined },
    upcoming: UPCOMING.filter((u) => u.nodes === "all" || u.nodes.includes(p.node)),
  };
}
