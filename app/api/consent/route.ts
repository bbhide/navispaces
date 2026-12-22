import { tx } from "@/lib/db";
import { changeConsent, currentLead } from "@/lib/session";
import { consentBody, readBody, refuseOtherOrigin } from "@/lib/validate";

export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const { data: body, error } = await readBody(req, consentBody);
  if (error) return error;
  const lead = await currentLead();
  if (!lead) return Response.json({ error: "Sign in first." }, { status: 401 });
  const now = await tx(async (q) => {
    const after = await changeConsent(q, lead.id, body);
    // Withdrawing permission to call also closes the contact window that the last enquiry opened.
    if (lead.consent_contact && !after.contact) await q("update leads set last_enquiry_at = null where id = $1", [lead.id]);
    return after;
  });
  return Response.json({ ok: true, consentContact: now.contact, consentAlerts: now.alerts });
}
