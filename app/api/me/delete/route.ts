import { q } from "@/lib/db";
import { currentLead, endSession } from "@/lib/session";

/** Erases the signed-in person's number, consent record and activity. */
export async function POST() {
  const lead = await currentLead();
  if (!lead) return Response.json({ error: "Sign in first." }, { status: 401 });
  await q("delete from events where visitor_id in (select id from visitors where lead_id = $1)", [lead.id]);
  await q("delete from visitors where lead_id = $1", [lead.id]);
  await q("delete from consent_log where lead_id = $1", [lead.id]);
  await q("delete from sessions where lead_id = $1", [lead.id]);
  await q("delete from leads where id = $1", [lead.id]);
  await endSession();
  return Response.json({ ok: true });
}
