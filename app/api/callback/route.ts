import { getProject } from "@/lib/catalog";
import { q } from "@/lib/db";
import { currentLead, record, visitorId } from "@/lib/session";

/** A callback or WhatsApp request. This is the recorded enquiry that opens the seven-day contact window. */
export async function POST(req: Request) {
  const lead = await currentLead();
  if (!lead) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const slug = body.slug && getProject(body.slug) ? String(body.slug) : null;
  const channel = body.channel === "whatsapp" ? "whatsapp" : "call";
  await q("update leads set last_enquiry_at = now() where id = $1", [lead.id]);
  await record(await visitorId(), "callback", slug, { channel });
  return Response.json({ ok: true });
}
