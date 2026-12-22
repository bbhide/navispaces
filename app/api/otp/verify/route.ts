import { randomUUID } from "node:crypto";
import { q } from "@/lib/db";
import { CONSENT_WORDING, maskPhone, normalisePhone, record, startSession, visitorId } from "@/lib/session";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const phone = normalisePhone(body.phone);
  const code = String(body.code ?? "").trim();
  if (!phone) return Response.json({ error: "Enter a 10-digit Indian mobile number." }, { status: 400 });

  const [otp] = await q<{ code: string; expired: boolean; attempts: number }>(
    "select code, expires_at < now() as expired, attempts from otps where phone = $1",
    [phone],
  );
  if (!otp) return Response.json({ error: "Request a code first." }, { status: 400 });
  if (otp.expired) return Response.json({ error: "That code has expired. Request a new one." }, { status: 400 });
  if (otp.attempts >= 5) return Response.json({ error: "Too many tries. Request a new code." }, { status: 429 });
  if (otp.code !== code) {
    await q("update otps set attempts = attempts + 1 where phone = $1", [phone]);
    return Response.json({ error: "That code does not match. Check it and try again." }, { status: 400 });
  }
  await q("delete from otps where phone = $1", [phone]);

  const contact = body.consentContact === true;
  const alerts = body.consentAlerts === true;
  const [existing] = await q<{ id: string }>("select id from leads where phone = $1", [phone]);
  const id = existing?.id ?? randomUUID();
  if (!existing) await q("insert into leads (id, phone) values ($1, $2)", [id, phone]);
  await q(
    `update leads set
       consent_contact = $2, consent_contact_at = case when $2 then now() else consent_contact_at end,
       consent_alerts = $3, consent_alerts_at = case when $3 then now() else consent_alerts_at end,
       last_enquiry_at = case when $2 then now() else last_enquiry_at end
     where id = $1`,
    [id, contact, alerts],
  );
  await q("insert into consent_log (lead_id, kind, granted, wording) values ($1, 'contact', $2, $3), ($1, 'alerts', $4, $5)", [
    id,
    contact,
    CONSENT_WORDING.contact,
    alerts,
    CONSENT_WORDING.alerts,
  ]);

  const visitor = await visitorId();
  await q("update visitors set lead_id = $1 where id = $2", [id, visitor]);
  await startSession(id);
  await record(visitor, "login", null, { reason: String(body.reason ?? "").slice(0, 60) || null });
  return Response.json({ ok: true, lead: { phone: maskPhone(phone), consentContact: contact, consentAlerts: alerts } });
}
