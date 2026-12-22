import { listNames } from "./compare";
import type { Status } from "./types";

/** ₹49.3 L, ₹1.14 Cr */
export function price(n: number): string {
  if (n >= 1e7) return `₹${trim(n / 1e7, 2)} Cr`;
  if (n >= 1e5) return `₹${trim(n / 1e5, 1)} L`;
  return rupees(n);
}

function trim(v: number, dp: number): string {
  return v.toFixed(dp).replace(/\.?0+$/, "");
}

/** ₹12,34,567 */
export function rupees(n: number): string {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2028-06" -> "Jun 2028" */
export function month(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** "2026-12-18" -> "18 Dec 2026" */
export function day(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function statusLabel(s: Status): string {
  return s === "ready" ? "Ready to move" : s === "new-launch" ? "New launch" : "Under construction";
}

export function possessionLabel(status: Status, possession: string): string {
  return status === "ready" ? "Ready to move" : `Possession ${month(possession)}`;
}

export function distance(k: number): string {
  return k < 1 ? `${Math.round(k * 100) * 10} m` : `${k.toFixed(1)} km`;
}

/** "1, 2 and 3 BHK", with a 0 read as a studio. For the middle of a sentence. */
export function flatsText(bhks: number[]): string {
  const rooms = bhks.filter((b) => b > 0).map(String);
  const words = rooms.length ? `${listNames(rooms)} BHK` : "";
  return bhks.includes(0) ? (words ? `studio and ${words}` : "studio") : words;
}

/** The same with a capital, for a label or the start of a line. */
export function bhkList(bhks: number[]): string {
  return flatsText(bhks).replace(/^s/, "S");
}

/** The day in India, YYYY-MM-DD. India has one time zone and no daylight saving. */
export function indiaDay(at = new Date()): string {
  return new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function daysSince(ymd: string, now = new Date()): number {
  return Math.floor((now.getTime() - new Date(`${ymd}T00:00:00+05:30`).getTime()) / 864e5);
}
