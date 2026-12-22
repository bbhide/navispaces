import { adminRoute, readJson } from "@/lib/admin/http";
import { setTier, tierBody } from "@/lib/admin/projects";

/** Changes the tier: { tier, reason }. Held needs a reason. */
export const POST = adminRoute("data", async ({ req, staff, params }) => {
  const { tier, reason } = await readJson(req, tierBody);
  await setTier(staff, params.slug, tier, reason);
});
