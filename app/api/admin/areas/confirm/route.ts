import { confirmDrafts } from "@/lib/admin/areas";
import { adminRoute } from "@/lib/admin/http";

/** Confirms every draft outline together. Answers with their addresses and how many positions are now trusted. */
export const POST = adminRoute("data", async ({ staff }) => confirmDrafts(staff));
