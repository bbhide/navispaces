import { adminProjects } from "@/lib/catalog";
import { q } from "@/lib/db";
import type { ReasonCode } from "@/lib/publish";
import { publicState } from "./bulk";

export interface Counts {
  total: number;
  /** Every project is one of these three. */
  yes: number; ready: number; blocked: number;
  stale: number;
  /** The most common first. A project blocked by two things is counted under both. */
  reasons: { code: ReasonCode; n: number }[];
}

export async function catalogueCounts(): Promise<Counts> {
  const out: Counts = { total: 0, yes: 0, ready: 0, blocked: 0, stale: 0, reasons: [] };
  const by = new Map<ReasonCode, number>();
  for (const p of await adminProjects()) {
    out.total++;
    out[publicState(p)]++;
    if (p.stale) out.stale++;
    for (const code of new Set(p.reasons.map((r) => r.code))) by.set(code, (by.get(code) ?? 0) + 1);
  }
  out.reasons = [...by].map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n);
  return out;
}

export interface LatestImport {
  started_at: Date; started_by: string; dry_run: boolean; status: "running" | "done" | "refused" | "failed"; refused_reason: string | null;
  registrations: number | null; created: number | null; changed: number | null; projects_created: number | null;
}
export async function latestImport(): Promise<LatestImport | undefined> {
  return (await q<LatestImport>("select started_at, started_by, dry_run, status, refused_reason, registrations, created, changed, projects_created from import_runs order by id desc limit 1"))[0];
}
