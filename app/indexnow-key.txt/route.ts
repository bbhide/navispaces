import { indexNowKey } from "@/lib/indexnow";

export const dynamic = "force-dynamic";

/** Proves to IndexNow that the key in our messages is ours. The key is public by design. */
export async function GET(): Promise<Response> {
  const key = indexNowKey();
  return key ? new Response(key, { headers: { "content-type": "text/plain; charset=utf-8" } }) : new Response("Not found", { status: 404 });
}
