import { adminRoute, readJson } from "@/lib/admin/http";
import { phasesBody, savePhases } from "@/lib/admin/projects";

/** The whole list of MahaRERA registrations. */
export const PUT = adminRoute("data", async ({ req, staff, params }) => {
  await savePhases(staff, params.slug, await readJson(req, phasesBody));
});
