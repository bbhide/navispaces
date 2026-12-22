import { projectName } from "@/lib/catalog";
import { q } from "@/lib/db";
import { contactRefusal, contactWindow } from "@/lib/score";
import { maskPhone } from "@/lib/session";
import type { DeskLead, LeadStatus } from "@/components/desk/types";
import { STATUSES } from "@/components/desk/types";

export const PAGE_SIZE = 50;
export const NO_STORE = { headers: { "cache-control": "no-store" } };

export const fail = (status: number, error: string, extra: object = {}) =>
  Response.json({ error, ...extra }, { status, ...NO_STORE });

/**
 * The body of a write. Insisting on the JSON content type means another website cannot make a signed-in staff
 * member's browser send one: browsers ask permission first for that type across sites, and we never give it.
 */
export async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  if (!req.headers.get("content-type")?.startsWith("application/json")) return null;
  const body = await req.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body : null;
}

export interface LeadRow {
  id: string;
  phone: string;
  created_at: Date;
  consent_contact: boolean;
  consent_alerts: boolean;
  last_enquiry_at: Date | null;
  is_sample: boolean;
  score: number;
  score_reasons: { label: string; points: number }[];
  last_seen_at: Date | null;
  status: LeadStatus;
  owner_id: number | null;
  owner_name: string | null;
  waiting: boolean;
}

export const LEAD_COLUMNS = `l.id, l.phone, l.created_at, l.consent_contact, l.consent_alerts, l.last_enquiry_at, l.is_sample,
  l.score, l.score_reasons, l.last_seen_at, l.status, l.owner_id, o.name as owner_name,
  exists (select 1 from callback_requests c where c.lead_id = l.id and c.answered_at is null) as waiting`;

export interface Filters {
  status?: unknown;
  owner?: unknown;
  search?: unknown;
}

/** Turns the desk's filters into SQL, or returns what is wrong with them. Unset filters match every lead. */
export function leadWhere(f: Filters): { where: string; params: unknown[] } | { error: string } {
  const params: unknown[] = [];
  const parts = ["true"];
  const add = (v: unknown) => `$${params.push(v)}`;

  const status = String(f.status ?? "");
  if (status) {
    if (!STATUSES.some((s) => s.key === status)) return { error: "Unknown status." };
    parts.push(`l.status = ${add(status)}`);
  }
  const owner = String(f.owner ?? "");
  if (owner === "none") parts.push("l.owner_id is null");
  else if (owner) {
    if (!/^\d{1,9}$/.test(owner)) return { error: "Unknown owner." };
    parts.push(`l.owner_id = ${add(Number(owner))}`);
  }
  const search = String(f.search ?? "").trim().slice(0, 60);
  const digits = search.replace(/[\s+-]/g, "");
  if (/^\d+$/.test(digits)) {
    // Longer endings are refused. Trying one digit at a time would spell out a masked number with no record of it,
    // and a whole number in the address would end up in the web server's log.
    if (digits.length < 2 || digits.length > 4) return { error: "Search by the last two to four digits of the number." };
    parts.push(`right(l.phone, ${digits.length}) = ${add(digits)}`);
  } else if (search) {
    // Buyers give no name, so words are matched against the projects they looked at.
    const slug = search.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!slug) return { error: "Search by the last digits of a number or by a project name." };
    parts.push(
      `exists (select 1 from visitors v join events e on e.visitor_id = v.id where v.lead_id = l.id and strpos(e.slug, ${add(slug)}) > 0)`,
    );
  }
  return { where: parts.join(" and "), params };
}

/** The projects each of these leads opened, most viewed first. */
async function projectsFor(ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!ids.length) return out;
  const rows = await q<{ lead_id: string; slug: string }>(
    `select v.lead_id, e.slug from events e join visitors v on v.id = e.visitor_id
     where v.lead_id = any($1::text[]) and e.slug is not null
     group by v.lead_id, e.slug order by count(*) desc, e.slug`,
    [ids],
  );
  for (const r of rows) {
    const name = await projectName(r.slug);
    if (name) out.set(r.lead_id, [...(out.get(r.lead_id) ?? []), name]);
  }
  return out;
}

/** What the page is given for each lead. The full number is never part of it. */
export async function toDeskLeads(rows: LeadRow[]): Promise<DeskLead[]> {
  const projects = await projectsFor(rows.map((r) => r.id));
  return rows.map((r) => {
    const refusal = contactRefusal(r);
    const window = contactWindow(r.last_enquiry_at?.toISOString() ?? null);
    return {
      id: r.id,
      phone: maskPhone(r.phone),
      sample: r.is_sample,
      createdAt: r.created_at.toISOString(),
      lastSeen: (r.last_seen_at ?? r.created_at).toISOString(),
      lastEnquiry: r.last_enquiry_at?.toISOString() ?? null,
      consentAlerts: r.consent_alerts,
      contact: refusal
        ? { ok: false, text: refusal.text }
        : { ok: true, text: `Can be contacted. ${window.daysLeft} ${window.daysLeft === 1 ? "day" : "days"} left in the seven-day window.` },
      score: r.score,
      reasons: r.score_reasons,
      projects: projects.get(r.id) ?? [],
      status: r.status,
      ownerId: r.owner_id,
      ownerName: r.owner_name,
      waiting: r.waiting,
    };
  });
}

export async function findLead(id: string): Promise<LeadRow | null> {
  const [row] = await q<LeadRow>(`select ${LEAD_COLUMNS} from leads l left join staff o on o.id = l.owner_id where l.id = $1`, [id]);
  return row ?? null;
}
