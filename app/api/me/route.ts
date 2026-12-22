import { currentLead, maskPhone, privateJson } from "@/lib/session";

export async function GET() {
  const lead = await currentLead();
  return privateJson({
    lead: lead
      ? { phone: maskPhone(lead.phone), consentContact: lead.consent_contact, consentAlerts: lead.consent_alerts }
      : null,
  });
}
