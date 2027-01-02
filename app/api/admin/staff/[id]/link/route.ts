import { idParam } from "@/lib/admin/fields";
import { adminRoute } from "@/lib/admin/http";
import { linkFor } from "@/lib/admin/staff";

/** A one-time link with which this person chooses their password. Shown once, to the admin who asked. */
export const POST = adminRoute("admin", async ({ staff, params }) => ({ link: await linkFor(staff, idParam(params.id)) }));
