import { areaBody, saveArea } from "@/lib/admin/areas";
import { adminRoute, readJson } from "@/lib/admin/http";

/** Changes the parts sent: name, centre, boundary, published. Answers with any warnings and how many positions are now trusted. */
export const PATCH = adminRoute("data", async ({ req, staff, params }) =>
  saveArea(staff, params.slug, await readJson(req, areaBody, 2 * 1024 * 1024)));
