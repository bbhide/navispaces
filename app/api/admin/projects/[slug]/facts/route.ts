import { adminRoute, readJson } from "@/lib/admin/http";
import { factsBody, saveFacts } from "@/lib/admin/projects";

/** Staff's own facts: name, dates, charges, amenities and so on. An empty value brings the register's back. */
export const PATCH = adminRoute("data", async ({ req, staff, params }) => {
  await saveFacts(staff, params.slug, await readJson(req, factsBody));
});
