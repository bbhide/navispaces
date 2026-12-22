import type { Card, Status } from "./types";

/**
 * How /api/pins sends every public project: lists instead of named fields, and each repeated word once. With 4,000
 * projects that is about a quarter of the size, which the visitor's phone has to read as well as download.
 */
export interface Pins {
  words: string[]; // developers, areas, stations and dates; pins point into it
  pins: Packed[];
}

type Packed = [
  name: string,
  /** The address, when it is not made from the name and the area. */
  slug: string | 0,
  /** The promoter instead, when flag 32 is set. */
  developer: number, node: number, nodeName: number,
  lat: number, lon: number, // in 1/100,000 of a degree, about a metre, from ORIGIN
  /** Tier, status, 3D tour and "no developer, only a promoter" in one number. */
  flags: number,
  possession: number, towers: number, floors: number,
  bhks: number, // one bit each
  priceMin: number | null, priceMax: number | null, ratePerSqft: number | null,
  lastChecked: number,
  station: number | null, mode: number, metres: number,
];

const TIERS: Card["tier"][] = ["full", "register", "held"];
const STATUSES: Status[] = ["new-launch", "under-construction", "ready"];
const ORIGIN = { lat: 19, lon: 73 };
const FINE = 100_000;

const address = (name: string, node: string) => `${name}-${node}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");

export function packPins(cards: Card[]): Pins {
  const words: string[] = [];
  const at = new Map<string, number>();
  const word = (w: string) => {
    let i = at.get(w);
    if (i === undefined) {
      i = words.push(w) - 1;
      at.set(w, i);
    }
    return i;
  };
  const pins = cards.map((c): Packed => [
    c.name, address(c.name, c.node) === c.slug ? 0 : c.slug,
    word(c.developer || (c.promoter ?? "")), word(c.node), word(c.nodeName),
    Math.round((c.lat - ORIGIN.lat) * FINE), Math.round((c.lon - ORIGIN.lon) * FINE),
    TIERS.indexOf(c.tier) + 4 * STATUSES.indexOf(c.status) + (c.tour3d ? 16 : 0) + (!c.developer && c.promoter ? 32 : 0),
    word(c.possession), c.towers, c.floors, c.bhks.reduce((bits, b) => bits | (1 << b), 0),
    c.priceMin, c.priceMax, c.ratePerSqft, word(c.lastChecked),
    c.station && word(c.station.name), word(c.station?.mode ?? ""), Math.round((c.station?.km ?? 0) * 100) * 10,
  ]);
  return { words, pins };
}

export function unpackPins({ words, pins }: Pins): Card[] {
  return pins.map(([name, slug, developer, node, nodeName, lat, lon, flags, possession, towers, floors, bhks, priceMin, priceMax, ratePerSqft, lastChecked, station, mode, metres]) => ({
    slug: slug || address(name, words[node]),
    name,
    developer: flags & 32 ? "" : words[developer],
    ...(flags & 32 && { promoter: words[developer] }),
    node: words[node],
    nodeName: words[nodeName],
    tier: TIERS[flags & 3],
    lat: ORIGIN.lat + lat / FINE,
    lon: ORIGIN.lon + lon / FINE,
    status: STATUSES[(flags >> 2) & 3],
    possession: words[possession],
    towers,
    floors,
    bhks: Array.from({ length: 31 }, (_, b) => b).filter((b) => bhks & (1 << b)),
    priceMin,
    priceMax,
    ratePerSqft,
    station: station === null ? null : { name: words[station], km: metres / 1000, mode: words[mode] || undefined },
    lastChecked: words[lastChecked],
    tour3d: Boolean(flags & 16),
  }));
}
