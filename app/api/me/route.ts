import { currentLead, maskPhone } from "@/lib/session";

export async function GET() {
  const lead = await currentLead();
  return Response.json({
    lead: lead
      ? { phone: maskPhone(lead.phone), consentContact: lead.consent_contact, consentAlerts: lead.consent_alerts }
      : null,
  });
}
