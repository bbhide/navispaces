import { allCards, getProject } from "@/lib/catalog";
import { lastChange } from "@/lib/developers";
import { MIN_PROJECTS, priceRange } from "@/lib/filters";
import { km } from "@/lib/geo";
import { allNodes } from "@/lib/nodes";
import { middle } from "@/lib/rates";
import chosen from "@/data/compare-pairs.json";
import type { Card, NodeInfo, Project } from "@/lib/types";

/** Two areas are compared when their centres are no further apart than this. */
export const NEIGHBOUR_KM = 12;

export interface AreaSide {
  node: NodeInfo;
  cards: Card[];
}

export type Comparison =
  | { kind: "areas"; slug: string; sides: [AreaSide, AreaSide] }
  | { kind: "projects"; slug: string; sides: [{ card: Card; project: Project }, { card: Card; project: Project }] };

/** Neighbouring areas that both have three or more public projects, each pair once, in alphabetical order. */
async function areaPairs(): Promise<Comparison[]> {
  const [nodes, cards] = await Promise.all([allNodes(), allCards()]);
  const sides = nodes
    .map((node) => ({ node, cards: cards.filter((c) => c.node === node.slug) }))
    .filter((s) => s.cards.length >= MIN_PROJECTS)
    .sort((a, b) => a.node.slug.localeCompare(b.node.slug));
  return sides.flatMap((a, i) =>
    sides.slice(i + 1)
      .filter((b) => km(a.node, b.node) <= NEIGHBOUR_KM)
      .map((b): Comparison => ({ kind: "areas", slug: `${a.node.slug}-vs-${b.node.slug}`, sides: [a, b] })),
  );
}

/** Only the pairs staff have listed in data/compare-pairs.json, and only while both pages are public. */
async function projectPairs(): Promise<Comparison[]> {
  const cards = new Map((await allCards()).map((c) => [c.slug, c]));
  const out: Comparison[] = [];
  for (const [a, b] of chosen as string[][]) {
    const [pa, pb, ca, cb] = [await getProject(a), await getProject(b), cards.get(a), cards.get(b)];
    if (a === b || !pa || !pb || !ca || !cb) continue;
    out.push({ kind: "projects", slug: `${a}-vs-${b}`, sides: [{ card: ca, project: pa }, { card: cb, project: pb }] });
  }
  return out;
}

export async function comparisons(): Promise<Comparison[]> {
  return [...(await areaPairs()), ...(await projectPairs())];
}

export async function comparisonModified(c: Comparison): Promise<Date> {
  return lastChange(c.kind === "areas" ? c.sides.flatMap((s) => s.cards.map((x) => x.slug)) : c.sides.map((s) => s.card.slug));
}

/** The comparison at this address; or the address it really lives at, when the two are the other way round. */
export async function findComparison(pair: string): Promise<{ comparison: Comparison } | { movedTo: string } | null> {
  const all = await comparisons();
  const comparison = all.find((c) => c.slug === pair);
  if (comparison) return { comparison };
  const parts = pair.split("-vs-");
  const other = parts.length === 2 ? `${parts[1]}-vs-${parts[0]}` : null;
  return other && all.some((c) => c.slug === other) ? { movedTo: `/compare/${other}` } : null;
}

export function areaFacts({ cards }: AreaSide) {
  const rates = cards.flatMap((c) => (c.ratePerSqft === null ? [] : [c.ratePerSqft]));
  const dated = cards.filter((c) => c.status !== "ready" && c.possession).map((c) => c.possession).sort();
  const distances = cards.flatMap((c) => (c.station ? [c.station.km] : []));
  return {
    count: cards.length,
    prices: priceRange(cards),
    rates: rates.length ? { low: Math.min(...rates), high: Math.max(...rates), count: rates.length } : null,
    ready: cards.filter((c) => c.status === "ready").length,
    possessionFrom: dated.at(0) ?? "",
    possessionTo: dated.at(-1) ?? "",
    stationMiddle: distances.length ? middle(distances.map((d) => ({ value: Math.round(d * 1000), weight: 1 }))) / 1000 : null,
    stationNearest: distances.length ? Math.min(...distances) : null,
    stationFurthest: distances.length ? Math.max(...distances) : null,
    stations: [...new Set(cards.flatMap((c) => (c.station ? [c.station.name] : [])))],
  };
}
