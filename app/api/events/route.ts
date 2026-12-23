import { getProject } from "@/lib/catalog";
import { allowEvent, clientAddress, isBot } from "@/lib/limits";
import { knownVisitor, record, recordReading, visitorId } from "@/lib/session";
import { eventBody, readBody, refuseOtherOrigin } from "@/lib/validate";

export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const { data: body, error } = await readBody(req, eventBody);
  if (error) return error;
  // Told that all is well, so there is nothing to probe. No cookie and no visitor row either.
  if (isBot(req)) return Response.json({ ok: true });
  if (!(await allowEvent(await knownVisitor(), clientAddress(req)))) return Response.json({ error: "Too much activity today." }, { status: 429 });
  const slug = body.slug && (await getProject(body.slug)) ? body.slug : null;
  if (body.type === "dwell" || body.type === "tool") {
    // Refused, not kept without its project: neither says anything unless we know what was read or used.
    if (body.slug && !slug) return Response.json({ error: "That request was not valid." }, { status: 400 });
    if (body.type === "dwell") await recordReading(await visitorId(), slug!, Number(body.meta!.seconds));
    else await record(await visitorId(), "tool", slug, { tool: body.meta!.tool });
    return Response.json({ ok: true });
  }
  const meta = body.meta && JSON.stringify(body.meta).length < 600 ? body.meta : null;
  await record(await visitorId(), body.type, slug, meta);
  return Response.json({ ok: true });
}
