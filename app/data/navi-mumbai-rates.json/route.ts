import { rateRows } from "@/lib/rates";
import { SITE } from "@/lib/site";
import { LICENCE } from "../licence";

export const dynamic = "force-dynamic";

export async function GET() {
  const rows = await rateRows();
  if (!rows.length) return new Response("Not found", { status: 404 });
  return Response.json(
    { source: `${SITE.url}/data`, licence: LICENCE, unit: "rupees per sq ft of carpet area", rows },
    { headers: { "cache-control": "public, max-age=60" } },
  );
}
