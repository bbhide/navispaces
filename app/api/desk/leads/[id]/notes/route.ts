import { audit } from "@/lib/audit";
import { tx } from "@/lib/db";
import { callbackAnswered } from "@/lib/notify";
import { requireStaff } from "@/lib/staff";
import { refuseOtherOrigin } from "@/lib/validate";
import type { DeskNote } from "@/components/desk/types";
import { fail, NO_STORE, readBody } from "../../../_lib";

/** Adds a note: { text }. Notes are never edited or removed, except when the buyer deletes their data. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const staff = await requireStaff("sales");
  if (staff instanceof Response) return staff;
  const { id } = await ctx.params;
  const body = await readBody(req);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text) return fail(400, "Write something first.");
  if (text.length > 2000) return fail(400, "Keep a note under 2,000 characters.");

  const note = await tx(async (run) => {
    // Touching the lead tells other open desks that it changed.
    const [lead] = await run("update leads set changed_at = clock_timestamp() where id = $1 returning id", [id]);
    if (!lead) return null;
    const [row] = await run<{ id: number; created_at: Date }>(
      "insert into lead_notes (lead_id, staff_id, body) values ($1, $2, $3) returning id, created_at",
      [id, staff.id, text],
    );
    // The audit outlives the lead, so it points at the note and does not copy it.
    await audit(staff, "lead_note", `lead:${id}`, { note: row.id }, run);
    await callbackAnswered(id, run);
    return row;
  });
  if (!note) return fail(404, "This lead no longer exists. The buyer may have deleted their data.");
  const out: DeskNote = { id: note.id, author: staff.name, text, at: note.created_at.toISOString() };
  return Response.json({ note: out }, { status: 201, ...NO_STORE });
}
