import { q } from "@/lib/db";
import { idParam } from "@/lib/admin/fields";
import { adminRoute, Refusal } from "@/lib/admin/http";
import { localImage } from "@/lib/storage";

/** A picture kept on this machine, for staff, whether or not the public may see it. */
export const GET = adminRoute("data", async ({ params }) => {
  const [row] = await q<{ url: string }>("select url from media where id = $1", [idParam(params.id)]);
  const image = row?.url.startsWith("/media/") ? await localImage(row.url.slice("/media/".length)) : null;
  if (!image) throw new Refusal("That picture is not here.", 404);
  return new Response(new Uint8Array(image.bytes), {
    headers: { "content-type": image.type, "cache-control": "private, max-age=300", "x-content-type-options": "nosniff" },
  });
});
