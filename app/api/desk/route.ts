import { auditView } from "@/lib/audit";
import { q } from "@/lib/db";
import { CONTACT_WINDOW_DAYS, scorePending } from "@/lib/score";
import { requireStaff } from "@/lib/staff";
import type { DeskPage, DeskPerson } from "@/components/desk/types";
import { fail, LEAD_COLUMNS, leadWhere, NO_STORE, PAGE_SIZE, toDeskLeads, type LeadRow } from "./_lib";

/**
 * One page of leads, best score first: ?status= ?owner=<id>|none ?search= ?page=.
 * With ?since=<cursor> it returns only the matching leads that changed after that reading.
 */
export async function GET(req: Request) {
  const staff = await requireStaff("sales");
  if (staff instanceof Response) return staff;

  const u = new URL(req.url).searchParams;
  const filter = leadWhere({ status: u.get("status"), owner: u.get("owner"), search: u.get("search") });
  if ("error" in filter) return fail(400, filter.error);
  const since = u.get("since");
  if (since !== null && Number.isNaN(Date.parse(since))) return fail(400, "Unknown cursor.");
  const page = Math.min(10_000, Math.max(1, Math.floor(Number(u.get("page")) || 1)));

  if (since === null) await auditView(staff, "desk_view");
  await scorePending();

  // Read before the leads, and set back a little, so a change being saved at this moment is sent twice, not never.
  const [{ cursor }] = await q<{ cursor: Date }>("select clock_timestamp() - interval '3 seconds' as cursor");
  const n = filter.params.length;
  const from = `from leads l left join staff o on o.id = l.owner_id where ${filter.where}`;
  const rows = since
    ? await q<LeadRow>(`select ${LEAD_COLUMNS} ${from} and l.changed_at >= $${n + 1} order by l.changed_at limit $${n + 2}`, [
        ...filter.params,
        new Date(since).toISOString(),
        PAGE_SIZE + 1,
      ])
    : await q<LeadRow>(
        `select ${LEAD_COLUMNS} ${from} order by l.score desc, l.last_seen_at desc nulls last, l.id limit $${n + 1} offset $${n + 2}`,
        [...filter.params, PAGE_SIZE, (page - 1) * PAGE_SIZE],
      );
  const reload = since !== null && rows.length > PAGE_SIZE;

  const [counts] = await q<{ total: number; reachable: number }>(
    `select count(*)::int as total,
       (count(*) filter (where l.consent_contact and l.last_enquiry_at > now() - make_interval(days => $${n + 1}::int)))::int as reachable
     from leads l where ${filter.where}`,
    [...filter.params, CONTACT_WINDOW_DAYS],
  );
  const [{ n: anonymous }] = await q<{ n: number }>(
    `select count(distinct e.visitor_id)::int as n from events e join visitors v on v.id = e.visitor_id
     where v.lead_id is null and e.created_at > now() - interval '24 hours'`,
  );

  const out: DeskPage = {
    leads: reload ? [] : await toDeskLeads(rows),
    ...counts,
    anonymous,
    pageSize: PAGE_SIZE,
    cursor: cursor.toISOString(),
    ...(reload && { reload }),
  };
  if (since === null) {
    out.me = { id: staff.id, name: staff.name, role: staff.role };
    out.staff = await q<DeskPerson>("select id, name, role from staff where active and role in ('admin', 'sales') order by name, id");
  }
  return Response.json(out, NO_STORE);
}
