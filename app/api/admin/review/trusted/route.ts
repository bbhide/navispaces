import { adminRoute, readJson } from "@/lib/admin/http";
import { acceptTrusted, trustedBody } from "@/lib/import/review";

/** Accepts one area's trusted positions together: { area, key }, where `key` came with the sample staff were shown. */
export const POST = adminRoute("data", async ({ req, staff }) => acceptTrusted(staff, await readJson(req, trustedBody)));
