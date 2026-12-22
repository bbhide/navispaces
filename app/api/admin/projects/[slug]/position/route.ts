import { adminRoute, readJson } from "@/lib/admin/http";
import { positionBody, savePosition } from "@/lib/admin/projects";

/** The pin, and whether a person has checked it. */
export const PUT = adminRoute("data", async ({ req, staff, params }) => {
  return (await savePosition(staff, params.slug, await readJson(req, positionBody))).value;
});
