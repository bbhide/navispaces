import { areaBody, saveArea } from "@/lib/admin/areas";
import { adminRoute, readJson } from "@/lib/admin/http";

/** Changes the parts sent: name, centre, boundary, published. */
export const PATCH = adminRoute("data", async ({ req, staff, params }) => {
  await saveArea(staff, params.slug, await readJson(req, areaBody, 2 * 1024 * 1024));
});
