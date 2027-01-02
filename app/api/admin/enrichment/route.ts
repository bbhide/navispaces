import { z } from "zod";
import { adminRoute, readJson } from "@/lib/admin/http";
import { audit } from "@/lib/audit";
import { applyEnrichment, enrichmentDir } from "@/lib/enrich/apply";

const body = z.object({ dryRun: z.boolean({ error: "Say whether this is a dry run." }) });

/** Applies the bundles in DATA_DIR/enrichment and answers with the counts. */
export const POST = adminRoute("data", async ({ req, staff }) => {
  const { dryRun } = await readJson(req, body);
  const counts = await applyEnrichment({ dir: enrichmentDir(), by: staff.email, dryRun });
  const { skipped, ...rest } = counts;
  await audit(staff, dryRun ? "enrichment_dry_run" : "enrichment_run", null, { ...rest, skipped: skipped.length });
  return counts;
});
