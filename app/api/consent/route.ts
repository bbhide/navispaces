import { q } from "@/lib/db";
import { CONSENT_WORDING, currentLead } from "@/lib/session";

export async function POST(req: Request) {
  const lead = await currentLead();
  if (!lead) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const contact = body.contact === true;
  const alerts = body.alerts === true;
  await q(
    `update leads set consent_contact = $2, consent_contact_at = now(), consent_alerts = $3, consent_alerts_at = now(),
       last_enquiry_at = case when $2 then last_enquiry_at else null end
     where id = $1`,
    [lead.id, contact, alerts],
  );
  await q("insert into consent_log (lead_id, kind, granted, wording) values ($1, 'contact', $2, $3), ($1, 'alerts', $4, $5)", [
    lead.id,
    contact,
    CONSENT_WORDING.contact,
    alerts,
    CONSENT_WORDING.alerts,
  ]);
  return Response.json({ ok: true, consentContact: contact, consentAlerts: alerts });
}
