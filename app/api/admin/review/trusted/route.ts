import { adminRoute, readJson } from "@/lib/admin/http";
import { acceptTrusted, trustedBody } from "@/lib/import/review";

/** Accepts the trusted positions listed on one page of the queue: { ids }. */
export const POST = adminRoute("data", async ({ req, staff }) => {
  await acceptTrusted(staff, (await readJson(req, trustedBody)).ids);
});
