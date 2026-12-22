import { adminRoute, readJson } from "@/lib/admin/http";
import { addStaff, staffBody } from "@/lib/admin/staff";

export const POST = adminRoute("admin", async ({ req, staff }) => {
  await addStaff(staff, await readJson(req, staffBody));
});
