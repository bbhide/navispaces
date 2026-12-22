import type { Card } from "./types";
import { price } from "./format";

/** The only filtered pages that exist as URLs. Everything else is map state and stays out of search engines. */
export const PAGE_FILTERS: Record<string, { label: string; test: (c: Card) => boolean }> = {
  "1-bhk": { label: "1 BHK flats", test: (c) => c.bhks.includes(1) },
  "2-bhk": { label: "2 BHK flats", test: (c) => c.bhks.includes(2) },
  "3-bhk": { label: "3 BHK flats", test: (c) => c.bhks.includes(3) },
  "ready-to-move": { label: "Ready to move flats", test: (c) => c.status === "ready" },
  "under-construction": { label: "Under construction projects", test: (c) => c.status === "under-construction" },
  "new-launch": { label: "New launch projects", test: (c) => c.status === "new-launch" },
  "under-75-lakh": { label: "Flats under ₹75 lakh", test: (c) => c.priceMin <= 7500000 },
  "under-1-crore": { label: "Flats under ₹1 crore", test: (c) => c.priceMin <= 10000000 },
};

/** A filtered page is published only when it has enough projects to be useful. */
export const MIN_PROJECTS = 3;

export interface FilterState {
  node: string; // "all" or a node key
  bhk: number; // 0 = any
  budget: number; // 0 = any, else maximum starting price
  status: string; // "any" or a status
  q: string; // words typed into the name search, "" = none
}

export const NO_FILTER: FilterState = { node: "all", bhk: 0, budget: 0, status: "any", q: "" };

export function stateFor(node: string, filter?: string): FilterState {
  const s: FilterState = { ...NO_FILTER, node };
  if (!filter) return s;
  if (filter.endsWith("-bhk")) s.bhk = Number(filter[0]);
  if (filter === "ready-to-move") s.status = "ready";
  if (filter === "under-construction" || filter === "new-launch") s.status = filter;
  if (filter === "under-75-lakh") s.budget = 7500000;
  if (filter === "under-1-crore") s.budget = 10000000;
  return s;
}

/** Lower case, accents and punctuation dropped, so "sai-krupa" and "Sai Krupa" match. */
function plain(text: string): string {
  return text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Every typed word must appear somewhere in the project's or the developer's name, so "north bay" finds Northbay. */
export function matchesName(c: Card, q: string): boolean {
  const words = plain(q).split(" ").filter(Boolean);
  const hay = plain(`${c.name} ${c.developer}`);
  return words.every((w) => hay.includes(w));
}

export function applyFilters(cards: Card[], f: FilterState): Card[] {
  return cards.filter(
    (c) =>
      matchesName(c, f.q) &&
      (f.node === "all" || c.node === f.node) &&
      (f.bhk === 0 || c.bhks.includes(f.bhk)) &&
      (f.budget === 0 || c.priceMin <= f.budget) &&
      (f.status === "any" || c.status === f.status),
  );
}

export function priceRange(cards: Card[]): string {
  if (!cards.length) return "";
  return `${price(Math.min(...cards.map((c) => c.priceMin)))} to ${price(Math.max(...cards.map((c) => c.priceMax)))}`;
}
