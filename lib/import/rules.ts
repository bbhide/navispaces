import { inBoundary } from "../geo";
import type { Boundary, Status, Tier } from "../types";
import type { PhaseFacts } from "./extract";

/*
 * The import's judgements, as functions of their arguments alone: which tier, which map position to believe, what
 * status a filing amounts to. A fact that is not known never counts in a project's favour.
 */

/** Assumptions, to be settled with real counts per node. */
export const RULES = {
  /** Fewer flats than this is too small to list. */
  minUnits: 20,
  /** Finished longer ago than this is no longer a new-home listing. */
  completedYears: 3,
  /** A point used by more projects than this is a default the geocoder fell back to, not a site. */
  maxProjectsPerPoint: 3,
  /** Refuse a run whose registrations fell by more than this against the last good one. */
  maxFall: 0.1,
  /** Refuse a run when more than this share of the rows in one file is bad. */
  maxBad: 0.02,
} as const;

// Tiers.

export const REASON = {
  lapsed: "The registration has lapsed",
  deregistered: "The registration was cancelled",
  abeyance: "The registration is in abeyance",
  plotted: "Plots, not flats",
  commercial: "Commercial only",
  old: `Completed more than ${RULES.completedYears} years ago`,
  small: `Fewer than ${RULES.minUnits} flats`,
  detail: "Not enough register detail yet",
  position: "Its position on the map is not trusted yet",
} as const;

type Kind = "residential" | "plotted" | "commercial" | null;

/** Null when the type is missing or is wording we do not recognise. */
export function kindOf(p: Pick<PhaseFacts, "project_type" | "residential_units" | "non_residential_units" | "max_floors_proposed" | "max_floors_sanctioned">): Kind {
  const t = p.project_type ?? "";
  // A third of older filings say only "Others". Homes counted in a filed building answer it; nothing else does.
  if (/^\s*others?\s*$/i.test(t) && ((p.max_floors_proposed ?? 0) > 0 || (p.max_floors_sanctioned ?? 0) > 0)) {
    if ((p.residential_units ?? 0) > 0) return "residential";
    if (p.residential_units === 0 && (p.non_residential_units ?? 0) > 0) return "commercial";
  }
  if (/plot/i.test(t)) return "plotted";
  if (/resid|housing|mixed/i.test(t)) return p.residential_units === 0 && (p.non_residential_units ?? 0) > 0 ? "commercial" : "residential";
  if (/commerc|shop|office|industr/i.test(t)) return "commercial";
  return null;
}

/**
 * Only the register's own status settles that a building is finished. A filed certificate may be for one building of
 * several, and "materialized" is RERA Inspector's inference, partly from such certificates. With a completion date
 * still to come either one disagrees with it, so whether the project is finished is not known.
 */
export function statusOf(p: Pick<PhaseFacts, "completion_evidence" | "current_completion_date">, today: string): Status | null {
  const due = p.current_completion_date;
  const settled = p.completion_evidence === "portal_status" || p.completion_evidence === "status_text";
  if (p.completion_evidence) return !settled && (!due || due > today) ? null : "ready";
  return due && due >= today ? "under-construction" : null;
}

/** The whole project's: finished only when every phase is. */
export function projectStatus(phases: PhaseFacts[], today: string): Status | null {
  const all = phases.map((p) => statusOf(p, today));
  if (all.includes("under-construction")) return "under-construction";
  return all.length && all.every((s) => s === "ready") ? "ready" : null;
}

function yearsBefore(today: string, years: number): string {
  return `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
}

/** A registration this recent makes an unfinished project a new launch. */
export const NEW_LAUNCH_MONTHS = 12;

/** What the page says: an unfinished project whose newest registration is under a year old is a new launch. */
export function listedStatus(phases: PhaseFacts[], today: string): Status | null {
  const status = projectStatus(phases, today);
  if (status !== "under-construction") return status;
  const newest = phases.reduce<string | null>((a, p) => (p.registration_date && (!a || p.registration_date > a) ? p.registration_date : a), null);
  return newest && newest > yearsBefore(today, NEW_LAUNCH_MONTHS / 12) ? "new-launch" : status;
}

/**
 * What the import brings in: homes still being built, under a registration in force, big enough to list. Everything
 * else (finished, lapsed, plots, shops, too small, or too little filed to tell) is left out. Decided 2 January 2027.
 */
export function inScope(phases: PhaseFacts[], today: string): boolean {
  return projectStatus(phases, today) === "under-construction" && tierFor(phases, true, today).tier === "register";
}

/** Register or Held, and why. Full is only ever staff's choice. `today` is YYYY-MM-DD. */
export function tierFor(phases: PhaseFacts[], positionTrusted: boolean, today: string): { tier: Tier; reason: string | null } {
  const held = (reason: string) => ({ tier: "held" as const, reason });
  // The page lists every phase, so one bad registration holds the project.
  const some = (reason: string, n: number) => held(phases.length > 1 ? `${reason} (${n} of ${phases.length} phases)` : reason);
  const count = (f: (p: PhaseFacts) => boolean) => phases.filter(f).length;

  const lapsed = count((p) => p.is_lapsed === true);
  if (lapsed) return some(REASON.lapsed, lapsed);
  const cancelled = count((p) => p.is_deregistered === true);
  if (cancelled) return some(REASON.deregistered, cancelled);
  const abeyance = count((p) => p.is_in_abeyance === true);
  if (abeyance) return some(REASON.abeyance, abeyance);

  const kinds = phases.map(kindOf);
  if (phases.length && kinds.every((k) => k === "plotted")) return held(REASON.plotted);
  if (phases.length && kinds.every((k) => k === "plotted" || k === "commercial")) return held(REASON.commercial);

  const cutoff = yearsBefore(today, RULES.completedYears);
  if (phases.length && phases.every((p) => statusOf(p, today) === "ready" && p.current_completion_date && p.current_completion_date < cutoff)) {
    return held(REASON.old);
  }

  // Shops count towards total_units, so on a mixed project the total does not say how many flats there are.
  const flats = phases.map((p) => p.residential_units ?? (/mixed/i.test(p.project_type ?? "") ? null : p.total_units));
  const known = flats.reduce<number>((n, u) => n + (u ?? 0), 0);
  const enough = known >= RULES.minUnits;
  if (phases.length && !enough && flats.every((u) => u !== null)) return held(REASON.small);

  const missing: string[] = [];
  if (!kinds.includes("residential")) missing.push("project type");
  if (!enough) missing.push("number of flats");
  if (phases.some((p) => p.is_lapsed === null || p.is_deregistered === null || p.is_in_abeyance === null)) missing.push("whether the registration is in force");
  if (!projectStatus(phases, today)) missing.push("whether it is finished");
  if (missing.length) return held(`${REASON.detail}: ${missing.join(", ")}`);

  return positionTrusted ? { tier: "register", reason: null } : held(REASON.position);
}

// Positions.

export type TrustCode = "pincode-centre" | "no-position" | "audit-wrong" | "shared-point" | "outside" | "draft-boundary" | "phases-apart";

/** Why a position is not believed, for staff. */
export const TRUST: Record<TrustCode, string> = {
  "pincode-centre": "Only the pincode is known, so there is no pin to show",
  "no-position": "The register gives no position",
  "audit-wrong": "RERA Inspector checked this pin by hand and found it wrong",
  "shared-point": "Too many other projects have this same point",
  outside: "No area outline contains this point",
  "draft-boundary": "The outline of this area has not been confirmed",
  "phases-apart": "Its phases fall in different areas",
};

export interface Point { lat: number; lon: number }

/** Two pins about a metre apart are the same pin. */
export const pointKey = (p: Point) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;

/** The point the extract gives for one phase, or why it gives none. Never a pincode's centre. */
export function pointOf(p: PhaseFacts): { point: Point; rank: number } | { point: null; code: TrustCode } {
  if ((p.pin_audit_verdict === "exact" || p.pin_audit_verdict === "near") && p.verified_lat !== null && p.verified_lng !== null) {
    return { point: { lat: p.verified_lat, lon: p.verified_lng }, rank: 0 };
  }
  if (p.geo_source === "pinloc-centroid" || p.geo_confidence === "low") return { point: null, code: "pincode-centre" };
  if (p.lat === null || p.lng === null) return { point: null, code: "no-position" };
  if (p.pin_audit_verdict === "wrong") return { point: null, code: "audit-wrong" };
  return { point: { lat: p.lat, lon: p.lng }, rank: 1 + ["geotag", "places", "nominatim"].indexOf(p.geo_source ?? "") || 4 };
}

/** The best point among a project's phases, trusted or not, for the register's side of the catalogue. */
export function bestPoint(phases: PhaseFacts[]): Point | null {
  return candidates(phases)[0] ?? null;
}

function candidates(phases: PhaseFacts[]): Point[] {
  return phases.map(pointOf).flatMap((x) => (x.point ? [x] : [])).sort((a, b) => a.rank - b.rank).map((x) => x.point);
}

export interface Outline { slug: string; boundary: Boundary | null; confirmed: boolean }

/** Square degrees, good enough to say which of two outlines is the smaller. */
function size(b: Boundary): number {
  const polygons = b.type === "Polygon" ? [b.coordinates] : b.coordinates;
  return polygons.reduce((sum, [ring = []]) => {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    return sum + Math.abs(a) / 2;
  }, 0);
}

const smallestAround = (p: Point, outlines: Outline[], confirmed: boolean): Outline | null =>
  outlines.filter((o) => o.confirmed === confirmed && o.boundary && inBoundary(p, o.boundary)).sort((a, b) => size(a.boundary!) - size(b.boundary!))[0] ?? null;

/**
 * The confirmed outline a point falls in. Where a town's outline holds a smaller node's, the smaller one is the answer.
 * A draft counts for nothing here, not even against a confirmed one around it.
 */
export const outlineFor = (p: Point, outlines: Outline[]) => smallestAround(p, outlines, true);

export interface PositionCheck { point: Point | null; node: string | null; code: TrustCode | null }

/** `code` null means trusted. `sharedBy` counts the different projects on a point, by pointKey. */
export function checkPosition(phases: PhaseFacts[], sharedBy: ReadonlyMap<string, number>, outlines: Outline[]): PositionCheck {
  const points = candidates(phases);
  if (!points.length) {
    const codes = phases.map((p) => { const x = pointOf(p); return x.point ? null : x.code; });
    return { point: null, node: null, code: codes.find((c) => c === "audit-wrong") ?? codes.find((c) => c === "pincode-centre") ?? "no-position" };
  }
  const checked = points.map((point): PositionCheck => {
    const outline = outlineFor(point, outlines);
    // A draft only proposes an area, for the review queue.
    const draft = outline ? null : smallestAround(point, outlines, false);
    const node = (outline ?? draft)?.slug ?? null;
    if ((sharedBy.get(pointKey(point)) ?? 0) > RULES.maxProjectsPerPoint) return { point, node, code: "shared-point" };
    return { point, node, code: outline ? null : draft ? "draft-boundary" : "outside" };
  });
  const trusted = checked.filter((c) => c.code === null);
  if (new Set(trusted.map((c) => c.node)).size > 1) return { ...trusted[0], code: "phases-apart" };
  return trusted[0] ?? checked[0];
}

// Prices.

/** The middle rate when each rate stands for `sales` agreements: half the agreements are at or below it. */
export function middleRate(rows: { rate: number; sales: number }[]): { rate: number; sales: number } {
  const sorted = [...rows].sort((a, b) => a.rate - b.rate);
  const sales = rows.reduce((n, r) => n + r.sales, 0);
  let seen = 0;
  for (const r of sorted) {
    seen += r.sales;
    if (seen * 2 >= sales) return { rate: r.rate, sales };
  }
  throw new Error("No rates to take the middle of.");
}

// Names of places.

const SPELLINGS: Record<string, string> = {
  ulawe: "ulwe", uluwe: "ulwe", rodpali: "roadpali", "taloje majkur": "taloja", "taloje panchnad": "taloja", taloje: "taloja",
  koparkhairane: "kopar-khairane", koparkharane: "kopar-khairane", belapur: "cbd-belapur", pushapak: "pushpak-nagar",
};

/** The node a filing names, by spelling alone. A hint for staff and for counting; never used to place a project. */
export function filedNode(locality: string | null, slugs: ReadonlySet<string>): string | null {
  const name = (locality ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const slug = SPELLINGS[name] ?? name.replace(/ /g, "-");
  return slugs.has(slug) ? slug : null;
}
