import { adminRoute, readJson } from "@/lib/admin/http";
import { publishBody, setPublished } from "@/lib/admin/projects";

/** Switches the public page on or off. Refused with the reasons when the publishing rules fail. */
export const POST = adminRoute("data", async ({ req, staff, params }) => {
  await setPublished(staff, params.slug, (await readJson(req, publishBody)).published);
});
