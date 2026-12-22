import { adminRoute } from "@/lib/admin/http";
import { checkedToday } from "@/lib/admin/projects";

/** "Checked today, no change." */
export const POST = adminRoute("data", async ({ staff, params }) => {
  await checkedToday(staff, params.slug);
});
