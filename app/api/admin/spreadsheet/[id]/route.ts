import { adminRoute } from "@/lib/admin/http";
import { applySheet } from "@/lib/admin/spreadsheet";

/** Applies a previewed spreadsheet: every row, or none. */
export const POST = adminRoute("data", async ({ staff, params }) => applySheet(staff, params.id));
