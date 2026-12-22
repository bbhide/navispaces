import type { Card, Project, Status } from "./types";
import { month, price, statusLabel } from "./format";

/** How many projects one list page shows. */
export const PAGE_SIZE = 24;

export interface PageOf<T> {
  items: T[];
  page: number;
  pages: number;
}

/** One page of a list. Null when that page does not exist, which the caller answers with a 404. */
export function pageOf<T>(all: T[], page: number): PageOf<T> | null {
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  if (!Number.isInteger(page) || page < 1 || page > pages) return null;
  return { items: all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), page, pages };
}

/** Reads ?page=. No value is page 1; anything that is not a plain whole number is NaN, so pageOf refuses it. */
export function pageNumber(raw: string | string[] | undefined): number {
  if (raw === undefined) return 1;
  return typeof raw === "string" && /^[1-9]\d{0,4}$/.test(raw) ? Number(raw) : NaN;
}

/** The address of one page of a list. Page 1 has no number, so it has only one address. */
export const pageHref = (path: string, page: number) => (page > 1 ? `${path}?page=${page}` : path);

/** "Ready to move", "Possession Jun 2028", or the stage alone when no date is known. */
export function possessionText(status: Status, possession: string): string {
  if (status === "ready" || !possession) return statusLabel(status);
  return `Possession ${month(possession)}`;
}

/** "₹49.3 L to ₹1.14 Cr", or null when there is no asking price. */
export function cardPrice(c: Pick<Card, "priceMin" | "priceMax">): string | null {
  return c.priceMin === null || c.priceMax === null ? null : `${price(c.priceMin)} to ${price(c.priceMax)}`;
}

/** The only filtered pages that exist as URLs. Everything else is map state and stays out of search engines. */
export const PAGE_FILTERS: Record<string, { label: string; test: (c: Card) => boolean }> = {
  "1-bhk": { label: "1 BHK flats", test: (c) => c.bhks.includes(1) },
  "2-bhk": { label: "2 BHK flats", test: (c) => c.bhks.includes(2) },
  "3-bhk": { label: "3 BHK flats", test: (c) => c.bhks.includes(3) },
  "ready-to-move": { label: "Ready to move flats", test: (c) => c.status === "ready" },
  "under-construction": { label: "Under construction projects", test: (c) => c.status === "under-construction" },
  "new-launch": { label: "New launch projects", test: (c) => c.status === "new-launch" },
  "under-75-lakh": { label: "Flats under ₹75 lakh", test: (c) => c.priceMin !== null && c.priceMin <= 7500000 },
  "under-1-crore": { label: "Flats under ₹1 crore", test: (c) => c.priceMin !== null && c.priceMin <= 10000000 },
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

/** Every typed word must appear somewhere in the project's or the developer's or promoter's name, so "north bay" finds Northbay. */
export function matchesName(c: Card, q: string): boolean {
  const words = plain(q).split(" ").filter(Boolean);
  const hay = plain(`${c.name} ${c.developer} ${c.promoter ?? ""}`);
  return words.every((w) => hay.includes(w));
}

export function applyFilters(cards: Card[], f: FilterState): Card[] {
  return cards.filter(
    (c) =>
      matchesName(c, f.q) &&
      (f.node === "all" || c.node === f.node) &&
      (f.bhk === 0 || c.bhks.includes(f.bhk)) &&
      (f.budget === 0 || (c.priceMin !== null && c.priceMin <= f.budget)) &&
      (f.status === "any" || c.status === f.status),
  );
}

export function priceRange(cards: Card[]): string {
  const priced = cards.filter((c) => c.priceMin !== null && c.priceMax !== null);
  if (!priced.length) return "";
  return `${price(Math.min(...priced.map((c) => c.priceMin!)))} to ${price(Math.max(...priced.map((c) => c.priceMax!)))}`;
}

export interface ListingPrices {
  low: number;
  high: number;
  /** When the prices were checked, one day for each project with any, oldest first. */
  checked: string[];
}

/**
 * The prices on a list page, for its text and its metadata alike. Only the flats the page is about count: the
 * cheapest 2 BHK, not the cheapest flat in a project that has one. Null when none of them has a price.
 */
export function listingPrices(shown: Card[], projects: Project[], filter?: string): ListingPrices | null {
  const want = stateFor("", filter);
  const slugs = new Set(shown.map((c) => c.slug));
  let low = Infinity, high = -Infinity;
  const checked: string[] = [];
  for (const p of projects) {
    if (!slugs.has(p.slug)) continue;
    const flats = p.configs.filter((f) => (!want.bhk || f.bhk === want.bhk) && (!want.budget || f.price <= want.budget));
    if (!flats.length) continue;
    for (const f of flats) [low, high] = [Math.min(low, f.price), Math.max(high, f.price)];
    checked.push(p.lastChecked);
  }
  return checked.length ? { low, high, checked: checked.sort() } : null;
}
