import { adminRoute, readJson } from "@/lib/admin/http";
import { changeSlug, slugBody } from "@/lib/admin/projects";

/** Changes the address. The old one keeps leading here. */
export const POST = adminRoute("data", async ({ req, staff, params }) => {
  const { slug } = await changeSlug(staff, params.slug, (await readJson(req, slugBody)).slug);
  return { slug };
});
