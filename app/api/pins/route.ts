import { createHash } from "node:crypto";
import { allCards } from "@/lib/catalog";
import { packPins } from "@/lib/pins";
import type { Card } from "@/lib/types";

// Read when asked, never at build time, when the real database may be out of reach.
export const dynamic = "force-dynamic";

// The catalogue hands out the same array until it is reloaded, so the text is made once per reload.
let last: { cards: Card[]; body: string; etag: string } | undefined;

/** Every public project, packed small (lib/pins.ts), for the map and the filters beside it. Nothing here depends on who asks. */
export async function GET(req: Request) {
  const cards = await allCards();
  if (last?.cards !== cards) {
    const body = JSON.stringify(packPins(cards));
    last = { cards, body, etag: `"${createHash("sha256").update(body).digest("base64url").slice(0, 22)}"` };
  }
  // Half a minute fresh and half a minute more while it refreshes: a saved price shows within a minute.
  const headers = { "cache-control": "public, max-age=30, stale-while-revalidate=30", etag: last.etag };
  const seen = req.headers.get("if-none-match")?.replace(/W\//g, "").split(/\s*,\s*/);
  if (seen?.includes(last.etag)) return new Response(null, { status: 304, headers });
  return new Response(last.body, { headers: { ...headers, "content-type": "application/json" } });
}
