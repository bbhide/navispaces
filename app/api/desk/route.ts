import { createHash, timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { projectName } from "@/lib/catalog";
import { q } from "@/lib/db";
import { contactWindow, scoreLead } from "@/lib/score";

interface LeadRow {
  id: string;
  phone: string;
  created_at: Date;
  consent_contact: boolean;
  consent_alerts: boolean;
  last_enquiry_at: Date | null;
  is_sample: boolean;
}
interface EventRow {
  lead_id: string;
  type: string;
  slug: string | null;
  meta: Record<string, unknown> | null;
  created_at: Date;
}

const digest = (s: string) => createHash("sha256").update(s).digest();

/** In production the desk stays shut until DESK_KEY is set, so a missing setting cannot expose phone numbers. */
function allowed(req: Request): boolean {
  const key = process.env.DESK_KEY;
  if (!key) return process.env.NODE_ENV !== "production";
  return timingSafeEqual(digest(req.headers.get("x-desk-key") ?? ""), digest(key));
}

/** Everything the sales desk shows. */
export async function GET(req: Request) {
  await connection();
  if (!allowed(req)) {
    return Response.json({ error: "The desk key is missing or wrong." }, { status: 401 });
  }
  const leads = await q<LeadRow>("select * from leads");
  const events = await q<EventRow>(
    `select v.lead_id, e.type, e.slug, e.meta, e.created_at
     from events e join visitors v on v.id = e.visitor_id
     where v.lead_id is not null order by e.created_at`,
  );
  const [{ n: anonymous }] = await q<{ n: number }>(
    `select count(distinct e.visitor_id)::int as n from events e join visitors v on v.id = e.visitor_id
     where v.lead_id is null and e.created_at > now() - interval '24 hours'`,
  );
  const byLead = new Map<string, EventRow[]>();
  for (const e of events) byLead.set(e.lead_id, [...(byLead.get(e.lead_id) ?? []), e]);

  const out = leads.map((l) => {
    const evs = byLead.get(l.id) ?? [];
    const timeline = evs.map((e) => ({
      type: e.type,
      slug: e.slug,
      project: projectName(e.slug),
      meta: e.meta,
      at: e.created_at.toISOString(),
    }));
    const { score, reasons } = scoreLead(timeline);
    const viewed = new Map<string, number>();
    for (const e of timeline) if (e.project) viewed.set(e.project, (viewed.get(e.project) ?? 0) + 1);
    return {
      id: l.id,
      phone: l.phone,
      sample: l.is_sample,
      createdAt: l.created_at.toISOString(),
      lastSeen: timeline.at(-1)?.at ?? l.created_at.toISOString(),
      consentContact: l.consent_contact,
      consentAlerts: l.consent_alerts,
      window: contactWindow(l.last_enquiry_at ? l.last_enquiry_at.toISOString() : null),
      score,
      reasons,
      projects: [...viewed.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name),
      timeline,
    };
  });
  out.sort((a, b) => b.score - a.score || b.lastSeen.localeCompare(a.lastSeen));
  return Response.json({ leads: out, anonymous, at: new Date().toISOString() }, { headers: { "cache-control": "no-store" } });
}
