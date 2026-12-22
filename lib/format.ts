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

export function bhkList(bhks: number[]): string {
  return `${bhks.join(", ")} BHK`;
}

export function daysSince(ymd: string, now = new Date()): number {
  return Math.floor((now.getTime() - new Date(`${ymd}T00:00:00+05:30`).getTime()) / 864e5);
}
