import { getProject } from "@/lib/catalog";
import { isBot, overEventCap } from "@/lib/limits";
import { record, visitorId } from "@/lib/session";
import { eventBody, readBody, refuseOtherOrigin } from "@/lib/validate";

export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const { data: body, error } = await readBody(req, eventBody);
  if (error) return error;
  // Told that all is well, so there is nothing to probe. No cookie and no visitor row either.
  if (isBot(req)) return Response.json({ ok: true });
  const visitor = await visitorId();
  if (await overEventCap(visitor)) return Response.json({ error: "Too much activity today." }, { status: 429 });
  const slug = body.slug && (await getProject(body.slug)) ? body.slug : null;
  const meta = body.meta && JSON.stringify(body.meta).length < 600 ? body.meta : null;
  await record(visitor, body.type, slug, meta);
  return Response.json({ ok: true });
}
