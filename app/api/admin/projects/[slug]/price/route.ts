import { adminRoute, readJson } from "@/lib/admin/http";
import { priceBody, recordPrice } from "@/lib/admin/projects";

/** Records a dated price. The answer says whether it became the current one. */
export const POST = adminRoute("data", async ({ req, staff, params }) => {
  const { value } = await recordPrice(staff, params.slug, await readJson(req, priceBody));
  return { current: value };
});
