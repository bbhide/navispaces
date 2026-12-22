import { createHash } from "node:crypto";
import { allCards } from "@/lib/catalog";
import type { Card } from "@/lib/types";

// Read when asked, never at build time, when the real database may be out of reach.
export const dynamic = "force-dynamic";

// The catalogue hands out the same array until it is reloaded, so the text is made once per reload.
let last: { cards: Card[]; body: string; etag: string } | undefined;

/** Every public project as a card, for the map and the filters beside it. Nothing here depends on who asks. */
export async function GET(req: Request) {
  const cards = await allCards();
  if (last?.cards !== cards) {
    const body = JSON.stringify({ pins: cards.map(compact) });
    last = { cards, body, etag: `"${createHash("sha256").update(body).digest("base64url").slice(0, 22)}"` };
  }
  // Half a minute fresh and half a minute more while it refreshes: a saved price shows within a minute.
  const headers = { "cache-control": "public, max-age=30, stale-while-revalidate=30", etag: last.etag };
  const seen = req.headers.get("if-none-match")?.replace(/W\//g, "").split(/\s*,\s*/);
  if (seen?.includes(last.etag)) return new Response(null, { status: 304, headers });
  return new Response(last.body, { headers: { ...headers, "content-type": "application/json" } });
}

/** A named list of fields, so nothing added to Card later is sent by accident. About a metre and ten metres are plenty. */
function compact(c: Card): Card {
  const at = (v: number, dp: number) => Number(v.toFixed(dp));
  return {
    slug: c.slug, name: c.name, developer: c.developer, node: c.node, nodeName: c.nodeName, tier: c.tier,
    lat: at(c.lat, 5), lon: at(c.lon, 5), status: c.status, possession: c.possession, towers: c.towers, floors: c.floors,
    bhks: c.bhks, priceMin: c.priceMin, priceMax: c.priceMax, ratePerSqft: c.ratePerSqft,
    station: c.station && { ...c.station, km: at(c.station.km, 2) },
    lastChecked: c.lastChecked, tour3d: c.tour3d || undefined,
  };
}
