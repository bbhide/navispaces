import { daysSince } from "./format";
import type { Media, Tier } from "./types";

/** Days since the last check after which a project is flagged to staff, and after which its page is hidden. */
export const STALE_AFTER_DAYS = 30;
export const HIDE_AFTER_DAYS = 45;

/** Whether the public may see a picture: a permission on file, or a credit and where it came from, and not withdrawn. */
export function mayShow(m: Pick<Media, "permission" | "credit" | "source_url" | "withdrawn">): boolean {
  return !m.withdrawn && Boolean(m.permission?.trim() || (m.credit?.trim() && m.source_url));
}

export type ReasonCode =
  | "held" | "facts" | "developer" | "node" | "position" | "rera" | "qr" | "price-source" | "costs" | "flats" | "last-checked" | "future-check" | "unchecked-45-days";

export interface Reason {
  code: ReasonCode;
  text: string; // shown to staff
}

export interface PublishInput {
  tier: Tier;
  heldReason?: string | null;
  name: string | null;
  developer: string | null;
  status: string | null;
  /** The node's slug, or null when the project is in none, or in one that is not published. */
  node: string | null;
  lat: number | null;
  lon: number | null;
  positionChecked: boolean;
  phases: { reraNo: string | null; qrUrl: string | null; promoter?: string | null }[];
  /** Where the prices the page shows come from: the cost sheet on a Full page, registered agreements on a Register one. */
  priceSource: string | null;
  /** What buyers paid, as shown on the page. Only whether there are any matters here. */
  registeredPrices?: readonly unknown[];
  lastChecked: string | null; // YYYY-MM-DD
  /** What the all-in cost on a Full page is made of. Null is not entered; 0 is an answer, except for floors. */
  costs: Record<keyof typeof COST_INPUTS, number | null>;
  /** The first floor that costs more. Not asked for when the floor rise is 0. */
  floorRiseFrom: number | null;
  /** The flats on sale. */
  flats: readonly { carpet: number | null; price: number | null }[];
  sample: boolean;
}

const COST_INPUTS = {
  floors: "floors", floorRise: "floor rise", parking: "parking", otherCharges: "other charges", maintenancePerSqft: "maintenance",
};

/** The companies that filed the project's registrations, each once. Not the developer: buyers may never have heard of them. */
export function promotersOf(phases: { promoter?: string | null }[]): string[] {
  return [...new Set(phases.flatMap((h) => h.promoter?.trim() || []))];
}

/** Who is behind a project, for a list or a card. Only a brand goes without a label. */
export const credit = (c: { developer: string; promoter?: string | null }): string => c.developer || (c.promoter ? `Promoter: ${c.promoter}` : "");

export interface PublishCheck {
  /** Everything that stops the page being public. Empty means it may be, if staff have switched it on. */
  reasons: Reason[];
  /** 30 days or more unchecked: staff should look, the page stays up. */
  stale: boolean;
  daysUnchecked: number | null;
}

/**
 * Why a project may not be public. Uses nothing but its arguments, so admin can run it on an unsaved form.
 *
 * Rules decided on 23 Dec 2026:
 *
 * Price source. It is needed only by a page that shows a price. A Full page always does. A Register page never shows
 * an asking price; it shows registered sales when there are any, and then the source is that record, dated by
 * `lastChecked`, the day the register was read. A Register project with no registered sales needs no price source,
 * and having none does not keep it off the site.
 *
 * Developer. Most registrations name only the company that filed, not the brand buyers know. Either will do. The page
 * must then call the company what it is, the registered promoter, and never the developer.
 *
 * Costs. A Full page gives an all-in cost, and one with a charge left out would be too low, so all of them must be in.
 *
 * Flats. That cost is worked out for a flat, so a Full page needs at least one with its carpet area and price.
 */
export function publishCheck(p: PublishInput, now = new Date()): PublishCheck {
  const reasons: Reason[] = [];
  const no = (code: ReasonCode, text: string) => reasons.push({ code, text });

  if (p.tier === "held") no("held", p.heldReason ? `Held: ${p.heldReason}` : "Held. Move it to the Full or Register tier first.");
  const unnamed = !p.name?.trim();
  if (unnamed || !p.status) no("facts", unnamed && !p.status ? "The name and status are missing." : `The ${unnamed ? "name" : "status"} is missing.`);
  if (!p.developer?.trim() && !promotersOf(p.phases).length) no("developer", "There is neither a developer nor a registered promoter.");
  if (!p.node) no("node", "It is not in a published node.");
  if (p.lat === null || p.lon === null || !p.positionChecked) no("position", "Its position on the map has not been checked.");
  if (!p.phases.length || p.phases.some((x) => !x.reraNo?.trim())) no("rera", "A MahaRERA number is missing.");
  if (!p.phases.length || p.phases.some((x) => !x.qrUrl?.trim())) no("qr", "The address for a MahaRERA QR code is missing.");
  const showsPrice = p.tier === "full" || (p.tier === "register" && Boolean(p.registeredPrices?.length));
  if (showsPrice && !p.priceSource?.trim()) no("price-source", "The price source is missing.");

  if (p.tier === "full") {
    const missing = Object.entries(COST_INPUTS).filter(([k]) => p.costs[k as keyof typeof COST_INPUTS] === null || (k === "floors" && !p.costs.floors));
    for (const [, label] of missing)
      no("costs", `The cost sheet is not complete: enter ${label}.${label === "floors" ? "" : " Enter 0 if there is no charge."}`);
    // Left out, the page would take the rise from floor 1, which is a guess. Asked for beside a missing floor rise too, so staff see both at once.
    if (p.costs.floorRise !== 0 && p.floorRiseFrom === null) no("costs", "The cost sheet is not complete: enter the first floor with a rise. It is not needed if the floor rise is 0.");
    if (!p.flats.some((f) => f.carpet && f.price)) no("flats", "There are no flats: enter at least one, with its carpet area and price.");
  }

  // Invented projects do not go out of date, so a demo does not empty itself after 45 days.
  const days = p.lastChecked ? daysSince(p.lastChecked, now) : null;
  if (days === null) no("last-checked", "The date it was last checked is missing.");
  else if (days < 0) no("future-check", "The date it was last checked is in the future.");
  else if (days >= HIDE_AFTER_DAYS && !p.sample) no("unchecked-45-days", `It was last checked ${days} days ago. Pages are hidden after ${HIDE_AFTER_DAYS}.`);

  return { reasons, stale: !p.sample && days !== null && days >= STALE_AFTER_DAYS, daysUnchecked: days };
}
