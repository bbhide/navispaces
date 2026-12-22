import { idParam } from "@/lib/admin/fields";
import { adminRoute, readJson } from "@/lib/admin/http";
import { editStaff, staffEditBody } from "@/lib/admin/staff";

/** Changes the role, or switches a person on or off. */
export const PATCH = adminRoute("admin", async ({ req, staff, params }) => {
  await editStaff(staff, idParam(params.id), await readJson(req, staffEditBody));
});
