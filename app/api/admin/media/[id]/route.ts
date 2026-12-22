import { adminRoute, readJson } from "@/lib/admin/http";
import { deleteMedia, editMedia, mediaEditBody } from "@/lib/admin/media";
import { idParam } from "@/lib/admin/fields";

export const PATCH = adminRoute("data", async ({ req, staff, params }) => {
  await editMedia(staff, idParam(params.id), await readJson(req, mediaEditBody));
});

export const DELETE = adminRoute("data", async ({ staff, params }) => {
  await deleteMedia(staff, idParam(params.id));
});
