import { adminProjects } from "../catalog";
import { q } from "../db";
import { daysSince } from "../format";
import { HIDE_AFTER_DAYS } from "../publish";

export interface Freshness {
  /** When RERA Inspector wrote the newest extract we imported. */
  extractAt: Date | null;
  extractDays: number | null;
  /** When the register itself was read, for what we hold. An extract made today can carry records read months ago. */
  oldestRead: string | null;
  newestRead: string | null;
  newestReadDays: number | null;
  /** Register pages switched on, and hidden for their age and nothing else. */
  hidden: number;
  /** Register pages not switched on that would be hidden for the same reason. */
  waiting: number;
}

export async function freshness(now = new Date()): Promise<Freshness> {
  const [[run], [read], pages] = await Promise.all([
    q<{ at: Date | null }>("select max(extract_at) as at from import_runs where status = 'done' and not dry_run"),
    q<{ oldest: string | null; newest: string | null }>(
      `select to_char(min(r.read_on), 'YYYY-MM-DD') as oldest, to_char(max(r.read_on), 'YYYY-MM-DD') as newest
       from project_register r join projects p on p.id = r.project_id where not p.sample`),
    adminProjects({ tier: "register" }),
  ]);
  const old = pages.filter((p) => !p.sample && p.daysUnchecked !== null && p.daysUnchecked >= HIDE_AFTER_DAYS && p.reasons.length === 1);
  return {
    extractAt: run.at,
    extractDays: run.at && Math.max(0, Math.floor((now.getTime() - run.at.getTime()) / 864e5)),
    oldestRead: read.oldest,
    newestRead: read.newest,
    newestReadDays: read.newest === null ? null : daysSince(read.newest, now),
    hidden: old.filter((p) => p.published).length,
    waiting: old.filter((p) => !p.published).length,
  };
}
