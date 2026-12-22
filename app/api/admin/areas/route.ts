import { createArea, newAreaBody } from "@/lib/admin/areas";
import { adminRoute, readJson } from "@/lib/admin/http";

/** Adds an area: { name, slug, lat, lon }. Without a slug, one is made from the name. */
export const POST = adminRoute("data", async ({ req, staff }) => createArea(staff, await readJson(req, newAreaBody)));
