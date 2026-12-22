import { audit } from "@/lib/audit";
import { tx } from "@/lib/db";
import { callbackAnswered } from "@/lib/notify";
import { contactRefusal } from "@/lib/score";
import { requireStaff } from "@/lib/staff";
import { refuseOtherOrigin } from "@/lib/validate";
import { fail, NO_STORE, readBody } from "../../../_lib";

/**
 * The only way to a full number. It refuses a lead that may not be contacted, and records who asked either way.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const staff = await requireStaff("sales");
  if (staff instanceof Response) return staff;
  if (!(await readBody(req))) return fail(400, "Body must be JSON.");
  const { id } = await ctx.params;
  const target = `lead:${id}`;

  return tx(async (run) => {
    const [lead] = await run<{ phone: string; consent_contact: boolean; last_enquiry_at: Date | null; is_sample: boolean }>(
      "select phone, consent_contact, last_enquiry_at, is_sample from leads where id = $1 for update",
      [id],
    );
    if (!lead) return fail(404, "This lead no longer exists. The buyer may have deleted their data.");
    // Sample numbers are invented, so one of them could belong to a stranger.
    const refusal = lead.is_sample
      ? { reason: "sample", text: "This is a sample lead. There is nobody to call." }
      : contactRefusal(lead);
    if (refusal) {
      await audit(staff, "lead_reveal_refused", target, { reason: refusal.reason }, run);
      return fail(403, refusal.text, { reason: refusal.reason });
    }
    await audit(staff, "lead_reveal", target, null, run);
    // Opening the number answers a waiting callback, and the other desks should see that.
    await callbackAnswered(id, run);
    await run("update leads set changed_at = clock_timestamp() where id = $1", [id]);
    return Response.json({ phone: lead.phone }, NO_STORE);
  });
}
