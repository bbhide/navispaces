import { bulkBody, exportProjects, runBulk } from "@/lib/admin/bulk";
import { adminRoute, readJson } from "@/lib/admin/http";
import { projectFilter } from "@/lib/admin/project-filter";
import { adminProjects } from "@/lib/catalog";

/** The addresses of every project that matches the filters of the list, for "select all that match". */
export const GET = adminRoute("data", async ({ req }) => {
  const asked = new URL(req.url).searchParams;
  const { filter } = projectFilter((name) => asked.get(name)?.trim() ?? "");
  return { slugs: (await adminProjects(filter)).map((p) => p.slug) };
});

/** One change to up to 500 projects. Answers with what was done and what was refused, or with a CSV file for "export". */
export const POST = adminRoute("data", async ({ req, staff }) => {
  const body = await readJson(req, bulkBody);
  return body.action === "export" ? exportProjects(staff, body.slugs) : runBulk(staff, body);
});
