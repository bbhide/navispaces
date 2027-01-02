import { audit } from "../audit";
import { invalidateCatalogue } from "../catalog";
import { tx } from "../db";
import { batches, lockCatalogue, todayUtc } from "./assess";
import type { PhaseFacts } from "./extract";
import { inScope } from "./rules";

/*
 * Takes out what an earlier import brought in and the present rules would not (inScope in rules.ts): finished, lapsed,
 * too small, not homes. Only projects no person has touched go. One that is public, or that staff or a buyer have done
 * anything to, stays whatever its state.
 */

export interface Pruned { projects: number; inScope: number; outOfScope: number; kept: number; deleted: number }

interface Row {
  id: number;
  phases: PhaseFacts[] | null;
  registrations: number;
  touched: boolean;
}

export async function prune(o: { write: boolean; by: string; today?: string }): Promise<Pruned> {
  const today = o.today ?? todayUtc();
  const out = await tx(async (t) => {
    await lockCatalogue(t);
    const rows = await t<Row>(
      `select p.id,
         (select jsonb_agg(f.facts order by h.sort, h.id) from phases h join register_filings f on f.phase_id = h.id where h.project_id = p.id) as phases,
         (select count(*)::int from phases h where h.project_id = p.id) as registrations,
         (p.published or p.position_checked or p.tier_set_by is not null or p.node_set_by is not null
           or exists (select 1 from project_staff s where s.project_id = p.id)
           or exists (select 1 from media m where m.project_id = p.id)
           or exists (select 1 from configurations c where c.project_id = p.id)
           or exists (select 1 from price_points c where c.project_id = p.id)
           or exists (select 1 from saved_projects v where v.project_id = p.id)
           or exists (select 1 from alerts a where a.project_id = p.id)
           or exists (select 1 from position_reviews v where v.project_id = p.id and v.decided_by is not null)
           or exists (select 1 from catalogue_changes c where c.project_id = p.id and c.source like 'staff:%')) as touched
       from projects p where not p.sample order by p.id`,
    );
    // A project staff made by hand has registrations the import never filed. It is theirs.
    const imported = rows.filter((r) => r.phases && r.phases.length === r.registrations);
    const outside = imported.filter((r) => !inScope(r.phases!, today));
    const go = outside.filter((r) => !r.touched).map((r) => r.id);
    if (o.write) {
      for (const part of batches(go, 500)) await t("delete from projects where id = any($1::int[])", [part]);
      await audit({ email: o.by }, "import_prune", null, { deleted: go.length, kept: outside.length - go.length }, t);
    }
    return { projects: rows.length, inScope: imported.length - outside.length, outOfScope: outside.length, kept: outside.length - go.length, deleted: o.write ? go.length : 0 };
  });
  if (o.write) invalidateCatalogue();
  return out;
}
