import { daysSince } from "./format";
import type { Tier } from "./types";

/** Days since the last check after which a project is flagged to staff, and after which its page is hidden. */
export const STALE_AFTER_DAYS = 30;
export const HIDE_AFTER_DAYS = 45;

export type ReasonCode =
  | "held" | "facts" | "node" | "position" | "rera" | "qr" | "price-source" | "last-checked" | "future-check" | "unchecked-45-days";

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
  phases: { reraNo: string | null; qrUrl: string | null }[];
  priceSource: string | null;
  lastChecked: string | null; // YYYY-MM-DD
  sample: boolean;
}

export interface PublishCheck {
  /** Everything that stops the page being public. Empty means it may be, if staff have switched it on. */
  reasons: Reason[];
  /** 30 days or more unchecked: staff should look, the page stays up. */
  stale: boolean;
  daysUnchecked: number | null;
}

/** Why a project may not be public. Uses nothing but its arguments, so admin can run it on an unsaved form. */
export function publishCheck(p: PublishInput, now = new Date()): PublishCheck {
  const reasons: Reason[] = [];
  const no = (code: ReasonCode, text: string) => reasons.push({ code, text });

  if (p.tier === "held") no("held", p.heldReason ? `Held: ${p.heldReason}` : "Held. Move it to the Full or Register tier first.");
  if (!p.name?.trim() || !p.developer?.trim() || !p.status) no("facts", "The name, developer or status is missing.");
  if (!p.node) no("node", "It is not in a published node.");
  if (p.lat === null || p.lon === null || !p.positionChecked) no("position", "Its position on the map has not been checked.");
  if (!p.phases.length || p.phases.some((x) => !x.reraNo?.trim())) no("rera", "A MahaRERA number is missing.");
  if (!p.phases.length || p.phases.some((x) => !x.qrUrl?.trim())) no("qr", "The address for a MahaRERA QR code is missing.");
  if (!p.priceSource?.trim()) no("price-source", "The price source is missing.");

  // Invented projects do not go out of date, so a demo does not empty itself after 45 days.
  const days = p.lastChecked ? daysSince(p.lastChecked, now) : null;
  if (days === null) no("last-checked", "The date it was last checked is missing.");
  else if (days < 0) no("future-check", "The date it was last checked is in the future.");
  else if (days >= HIDE_AFTER_DAYS && !p.sample) no("unchecked-45-days", `It was last checked ${days} days ago. Pages are hidden after ${HIDE_AFTER_DAYS}.`);

  return { reasons, stale: !p.sample && days !== null && days >= STALE_AFTER_DAYS, daysUnchecked: days };
}
