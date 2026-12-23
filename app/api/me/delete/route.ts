import { after } from "next/server";
import { crmHolds, tellDeleted } from "@/lib/crm";
import { tx } from "@/lib/db";
import { currentLead, endSession, forgetVisitor, knownVisitor, privateJson } from "@/lib/session";
import { keyedHash } from "@/lib/sms";
import { refuseOtherOrigin } from "@/lib/validate";

/**
 * Erases the signed-in person's number, consent record and activity, including what this browser did before
 * signing in. Sessions, notes and callback requests go with the lead row.
 */
export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const lead = await currentLead();
  if (!lead) return privateJson({ error: "Sign in first." }, 401);
  const visitor = await knownVisitor();
  const inCrm = await crmHolds(lead.id);
  await tx(async (q) => {
    // This browser's own id counts too if it never got joined to a number. One joined to somebody else does not.
    await q("delete from visitors where lead_id = $1 or (id = $2 and lead_id is null)", [lead.id, visitor]);
    await q("delete from consent_log where lead_id = $1", [lead.id]);
    await q("delete from otp_codes where phone_hash = $1", [keyedHash("phone", lead.phone)]);
    await q("delete from otps where phone = $1", [lead.phone]); // no longer written; old rows may remain
    await q("delete from leads where id = $1", [lead.id]);
  });
  if (inCrm) after(() => tellDeleted(lead.id, lead.phone));
  await endSession();
  await forgetVisitor();
  return privateJson({ ok: true });
}
