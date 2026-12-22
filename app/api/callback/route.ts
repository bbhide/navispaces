import { after } from "next/server";
import { getProject } from "@/lib/catalog";
import { q } from "@/lib/db";
import { notifyCallback } from "@/lib/notify";
import { currentLead, record, visitorId } from "@/lib/session";
import { callbackBody, readBody, refuseOtherOrigin } from "@/lib/validate";

/** A callback or WhatsApp request. This is the recorded enquiry that opens the seven-day contact window. */
export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const { data: body, error } = await readBody(req, callbackBody);
  if (error) return error;
  const lead = await currentLead();
  if (!lead) return Response.json({ error: "Sign in first." }, { status: 401 });
  const slug = body.slug && (await getProject(body.slug)) ? body.slug : null;
  await q("update leads set last_enquiry_at = now() where id = $1", [lead.id]);
  await record(await visitorId(), "callback", slug, { channel: body.channel }, lead.id);
  // Sales are told once the buyer has their answer; the mail provider can be slow.
  after(() => notifyCallback(lead.id));
  return Response.json({ ok: true });
}
