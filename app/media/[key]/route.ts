import { mayServe } from "@/lib/admin/media";
import { localImage } from "@/lib/storage";

/** Pictures kept on this server. With R2, the bucket's own address serves them instead. */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const image = !/[/\\]/.test(key) && (await mayServe(`/media/${key}`)) ? await localImage(key) : null;
  if (!image) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(image.bytes), {
    headers: {
      "Content-Type": image.type,
      "X-Content-Type-Options": "nosniff",
      // Short, so that a withdrawn permission takes effect soon.
      "Cache-Control": "public, max-age=300",
    },
  });
}
