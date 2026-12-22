import { adminRoute, readJson } from "@/lib/admin/http";
import { nodeBody, saveNode } from "@/lib/admin/projects";

/** The area the project is filed under. */
export const PUT = adminRoute("data", async ({ req, staff, params }) => {
  await saveNode(staff, params.slug, (await readJson(req, nodeBody)).node);
});
