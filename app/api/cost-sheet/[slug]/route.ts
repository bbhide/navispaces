import { getProject } from "@/lib/catalog";
import { allInCost, hasCosts } from "@/lib/cost";
import { bhkList, day, indiaDay, month, rupees, statusLabel } from "@/lib/format";
import { currentLead, record, visitorId } from "@/lib/session";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The full cost sheet. Only for signed-in visitors; opening it is recorded on their timeline. */
export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const p = await getProject(slug);
  if (!p || !hasCosts(p)) return new Response("No such project.", { status: 404 });
  const lead = await currentLead();
  if (!lead) return new Response(null, { status: 303, headers: { location: `/projects/${slug}` } });

  const u = new URL(req.url).searchParams;
  const cfg = p.configs[Number(u.get("c")) || 0] ?? p.configs[0];
  const floor = p.floors > 0 ? Math.min(p.floors, Math.max(1, Number(u.get("floor")) || p.floorRiseFrom)) : null;
  const opts = { floor, parking: u.get("parking") !== "0", woman: u.get("woman") === "1" };
  const cost = allInCost(p, cfg, opts);
  await record(await visitorId(), "cost_sheet", slug, { bhk: cfg.bhk, carpet: cfg.carpet, ...(floor !== null && { floor }) }, lead.id);

  const rows = cost.lines
    .map((l) => `<tr><td>${esc(l.label)}<small>${esc(l.note ?? "")}</small></td><td>${rupees(l.amount)}</td></tr>`)
    .join("");
  const flat = bhkList([cfg.bhk]);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Cost sheet: ${esc(p.name)}, ${flat}</title>
<style>
body{font:15px/1.5 system-ui,sans-serif;color:#10261f;max-width:640px;margin:0 auto;padding:28px 18px}
h1{font-size:26px;line-height:1.1;margin:0 0 4px}p{margin:0 0 14px;color:#5b6b66}
table{width:100%;border-collapse:collapse;margin:18px 0}td{padding:10px 0;border-bottom:1px solid #d9e0dc;vertical-align:top}
td:last-child{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}small{display:block;color:#5b6b66}
.total td{background:#f4c430;font-weight:700;font-size:18px;padding:12px 10px;border:1.5px solid #10261f}
.note{font-size:13px}button{font:inherit;padding:10px 16px;border:1.5px solid #10261f;background:#fff;border-radius:6px;cursor:pointer}
@media print{button,a{display:none}}
</style></head><body>
<h1>${esc(p.name)}</h1>
<p>${esc(p.developer)}, ${esc(p.nodeName)}. ${statusLabel(p.status)}${p.status === "ready" || !p.possession ? "" : `, possession ${month(p.possession)}`}.<br>
${flat}, ${cfg.carpet} sq ft carpet${floor === null ? "" : `, floor ${floor}`}. Registration no. ${esc(p.reraNo)}.</p>
<table>${rows}<tr class="total"><td>All-in cost</td><td>${rupees(cost.total)}</td></tr></table>
<p class="note">Prepared ${day(indiaDay())}. Prices last checked ${day(p.lastChecked)}. Source: ${esc(p.priceSource)}.
${p.sample ? "This is sample data for a prototype and does not describe a real project." : ""}
Stamp duty, registration and GST use standard Navi Mumbai rates and should be confirmed before payment.</p>
<button onclick="print()">Print or save as PDF</button>
<p class="note" style="margin-top:16px"><a href="/projects/${slug}#cost" style="color:#145f59">Back to ${esc(p.name)}</a></p>
</body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
