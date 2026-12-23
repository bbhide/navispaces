import { audit, auditView } from "@/lib/audit";
import { projectName } from "@/lib/catalog";
import { crmState } from "@/lib/crm";
import { q, tx } from "@/lib/db";
import { callbackAnswered } from "@/lib/notify";
import { rescoreLead } from "@/lib/score";
import { requireStaff } from "@/lib/staff";
import { refuseOtherOrigin } from "@/lib/validate";
import { STATUSES, type DeskDetail, type DeskEvent, type DeskNote } from "@/components/desk/types";
import { fail, findLead, interestFor, NO_STORE, readBody, toDeskLeads } from "../../_lib";

type Ctx = { params: Promise<{ id: string }> };

/** One lead with its latest activity and all its notes. */
export async function GET(_req: Request, ctx: Ctx) {
  const staff = await requireStaff("sales");
  if (staff instanceof Response) return staff;
  const { id } = await ctx.params;
  let row = await findLead(id);
  if (!row) return fail(404, "This lead no longer exists. The buyer may have deleted their data.");
  if (row.last_seen_at === null) {
    await rescoreLead(id);
    row = (await findLead(id)) ?? row;
  }
  await auditView(staff, "lead_view", `lead:${id}`);

  const events = await q<{ type: string; slug: string | null; meta: Record<string, unknown> | null; created_at: Date }>(
    `select e.type, e.slug, e.meta, e.created_at from events e join visitors v on v.id = e.visitor_id
     where v.lead_id = $1 order by e.created_at desc, e.id desc limit 200`,
    [id],
  );
  const timeline: DeskEvent[] = [];
  for (const e of events)
    timeline.push({ type: e.type, slug: e.slug, project: await projectName(e.slug), meta: e.meta, at: e.created_at.toISOString() });
  const notes = await q<{ id: number; name: string; body: string; created_at: Date }>(
    "select n.id, s.name, n.body, n.created_at from lead_notes n join staff s on s.id = n.staff_id where n.lead_id = $1 order by n.id desc",
    [id],
  );
  const interest = await interestFor([id]);
  const out: DeskDetail = {
    lead: (await toDeskLeads([row], interest))[0],
    interest: interest.get(id) ?? [],
    timeline,
    notes: notes.map((n): DeskNote => ({ id: n.id, author: n.name, text: n.body, at: n.created_at.toISOString() })),
    crm: await crmState(id, row),
  };
  return Response.json(out, NO_STORE);
}

/** Changes the status, the owner or both: { status?, ownerId? }. A null ownerId leaves the lead unowned. */
export async function PATCH(req: Request, ctx: Ctx) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const staff = await requireStaff("sales");
  if (staff instanceof Response) return staff;
  const { id } = await ctx.params;
  const body = await readBody(req);
  if (!body) return fail(400, "Body must be JSON.");
  const { status, ownerId } = body;
  if (status === undefined && ownerId === undefined) return fail(400, "Nothing to change.");
  if (status !== undefined && !STATUSES.some((s) => s.key === status)) return fail(400, "Unknown status.");
  if (ownerId !== undefined && ownerId !== null && !(Number.isInteger(ownerId) && Number(ownerId) < 2 ** 31))
    return fail(400, "Unknown owner.");

  const problem = await tx(async (run) => {
    const [old] = await run<{ status: string; owner_id: number | null }>(
      "select status, owner_id from leads where id = $1 for update",
      [id],
    );
    if (!old) return fail(404, "This lead no longer exists. The buyer may have deleted their data.");
    // Checked before anything is written, so a refused request changes nothing.
    if (ownerId != null && ownerId !== old.owner_id) {
      const [owner] = await run("select id from staff where id = $1 and active and role in ('admin', 'sales')", [ownerId]);
      if (!owner) return fail(400, "That person cannot own leads.");
    }
    if (status !== undefined && status !== old.status) {
      await run("update leads set status = $2 where id = $1", [id, status]);
      await audit(staff, "lead_status", `lead:${id}`, { from: old.status, to: status }, run);
      await callbackAnswered(id, run);
    }
    if (ownerId !== undefined && ownerId !== old.owner_id) {
      await run("update leads set owner_id = $2 where id = $1", [id, ownerId]);
      await audit(staff, "lead_owner", `lead:${id}`, { from: old.owner_id, to: ownerId }, run);
    }
    return null;
  });
  if (problem) return problem;
  const row = await findLead(id);
  return row ? Response.json({ lead: (await toDeskLeads([row]))[0] }, NO_STORE) : fail(404, "This lead no longer exists.");
}
