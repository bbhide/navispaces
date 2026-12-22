import { rateRows, toCsv } from "@/lib/rates";
import { SITE } from "@/lib/site";
import { LICENCE } from "../licence";

export const dynamic = "force-dynamic";

export async function GET() {
  const rows = await rateRows();
  if (!rows.length) return new Response("Not found", { status: 404 });
  return new Response(toCsv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="navi-mumbai-rates.csv"',
      "cache-control": "public, max-age=60",
      link: `<${LICENCE.url}>; rel="license", <${SITE.url}/data>; rel="describedby"`,
    },
  });
}
