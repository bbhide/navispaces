import { allCards, allPlaces } from "./catalog";
import { slugify } from "./developers";
import { MIN_PROJECTS } from "./filters";
import { km } from "./geo";
import { once } from "./once";
import type { Card, Place } from "./types";

/** "Near a station" means this far in a straight line. */
export const STATION_KM = 2;

export interface StationPage {
  slug: string; // "kharghar-station"
  name: string;
  modes: ("rail" | "metro")[];
  /** Nearest first. */
  projects: (Card & { km: number })[];
}

/** Stations with enough public projects within STATION_KM. A name served by both rail and metro is one page. */
export async function stationPages(): Promise<StationPage[]> {
  const [places, cards] = await Promise.all([allPlaces(), allCards()]);
  return once(cards, "stations", () => build(places, cards));
}

function build(places: Place[], cards: Card[]): StationPage[] {
  const stations = new Map<string, Place[]>();
  for (const p of places) {
    // As on project pages: lines without suburban trains are left out.
    if (p.kind !== "station" || p.line === "other") continue;
    const slug = `${slugify(p.name)}-station`;
    stations.set(slug, [...(stations.get(slug) ?? []), p]);
  }
  return [...stations]
    .map(([slug, halts]) => ({
      slug,
      name: halts[0].name,
      modes: [...new Set(halts.flatMap((h) => (h.mode ? [h.mode] : [])))].sort().reverse(),
      projects: cards
        .flatMap((c) => {
          const away = Math.min(...halts.map((h) => km(c, h)));
          return away <= STATION_KM ? [{ ...c, km: away }] : [];
        })
        .sort((a, b) => a.km - b.km),
    }))
    .filter((s) => s.projects.length >= MIN_PROJECTS)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function stationPage(slug: string): Promise<StationPage | undefined> {
  return (await stationPages()).find((s) => s.slug === slug);
}
