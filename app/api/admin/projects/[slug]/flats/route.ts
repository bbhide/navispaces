import { adminRoute, readJson } from "@/lib/admin/http";
import { configsBody, saveConfigs } from "@/lib/admin/projects";

/** The whole list of flats on sale. */
export const PUT = adminRoute("data", async ({ req, staff, params }) => {
  await saveConfigs(staff, params.slug, await readJson(req, configsBody));
});
