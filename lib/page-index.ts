import { comparisonModified, comparisons } from "@/app/compare/[pair]/pairs";
import { CALCULATOR_PATH, CALCULATOR_UPDATED } from "@/app/tools/stamp-duty-calculator-maharashtra/working";
import { allCards } from "./catalog";
import { developerPages, lastChange } from "./developers";
import { MIN_PROJECTS } from "./filters";
import { allNodeRates } from "./rates";
import { stationPages } from "./stations";

export interface PageEntry {
  path: string;
  lastModified: Date;
}

/**
 * Every page of these types that exists right now, for the sitemap. Each list comes from the same function the
 * page itself asks, so nothing is listed that would answer 404. Area, filter and project pages are not here.
 */
export async function pageIndex(): Promise<Record<"hubs" | "rates" | "stations" | "developers" | "comparisons" | "tools", PageEntry[]>> {
  const [cards, rates, stations, developers, pairs] = await Promise.all([
    allCards(), allNodeRates(), stationPages(), developerPages(), comparisons(),
  ]);
  const entry = async (path: string, slugs: string[]) => ({ path, lastModified: await lastChange(slugs) });
  const newestRate = rates.length ? new Date(Math.max(...rates.map((r) => r.lastModified.getTime()))) : null;
  return {
    hubs: cards.length >= MIN_PROJECTS ? [await entry("/navi-mumbai", cards.map((c) => c.slug))] : [],
    rates: rates.map((r) => ({ path: `/navi-mumbai/${r.node.slug}/property-rates`, lastModified: r.lastModified })),
    stations: await Promise.all(stations.map((s) => entry(`/navi-mumbai/near/${s.slug}`, s.projects.map((c) => c.slug)))),
    developers: await Promise.all(developers.map((d) => entry(`/developers/${d.slug}`, d.projects.map((c) => c.slug)))),
    comparisons: await Promise.all(pairs.map(async (c) => ({ path: `/compare/${c.slug}`, lastModified: await comparisonModified(c) }))),
    // The calculator uses no project data, so it is always there. The data page only when there is a series.
    tools: [
      { path: CALCULATOR_PATH, lastModified: new Date(CALCULATOR_UPDATED) },
      ...(newestRate ? [{ path: "/data", lastModified: newestRate }] : []),
    ],
  };
}
