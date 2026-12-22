import { parse, adminRoute, readUpload } from "@/lib/admin/http";
import { addMedia, mediaBody } from "@/lib/admin/media";
import { MAX_IMAGE_BYTES } from "@/lib/storage";

/** Uploads one picture: a form with `file`, `kind`, `alt` and the permission. */
export const POST = adminRoute("data", async ({ req, staff, params }) => {
  const { bytes, fields } = await readUpload(req, MAX_IMAGE_BYTES);
  return addMedia(staff, params.slug, bytes, parse(mediaBody, fields));
});
