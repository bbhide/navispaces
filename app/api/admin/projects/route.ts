import { adminRoute, readJson } from "@/lib/admin/http";
import { createProject, newProjectBody } from "@/lib/admin/projects";

/** Adds a project, held and unpublished. */
export const POST = adminRoute("data", async ({ req, staff }) => createProject(staff, await readJson(req, newProjectBody)));
