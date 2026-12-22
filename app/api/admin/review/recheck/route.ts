import { adminRoute } from "@/lib/admin/http";
import { recheck } from "@/lib/import/review";

/** Tests every position again, as after an area's outline is confirmed. */
export const POST = adminRoute("data", ({ staff }) => recheck(staff));
