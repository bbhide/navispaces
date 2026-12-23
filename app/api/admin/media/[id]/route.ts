import { adminRoute, readJson } from "@/lib/admin/http";
import { deleteMedia, editMedia, mediaEditBody } from "@/lib/admin/media";
import { idParam } from "@/lib/admin/fields";
import { q } from "@/lib/db";
import { removeImage } from "@/lib/storage";

export const PATCH = adminRoute("data", async ({ req, staff, params }) => {
  await editMedia(staff, idParam(params.id), await readJson(req, mediaEditBody));
});

export const DELETE = adminRoute("data", async ({ staff, params }) => {
  const id = idParam(params.id);
  // The file goes first: if it cannot be deleted, this throws and the picture stays listed, so staff know and can try again.
  const [row] = await q<{ url: string }>("select url from media where id = $1", [id]);
  if (row) await removeImage(row.url);
  await deleteMedia(staff, id);
});
