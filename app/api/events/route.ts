import { getProject } from "@/lib/catalog";
import { record, visitorId } from "@/lib/session";

const TYPES = new Set(["project_view", "long_view", "dwell", "compare", "investor_view", "search"]);

export async function POST(req: Request) {
  let body: { type?: string; slug?: string | null; meta?: unknown };
  try {
    body = JSON.parse(await req.text());
  } catch {
    return Response.json({ error: "Body must be JSON." }, { status: 400 });
  }
  if (!body.type || !TYPES.has(body.type)) return Response.json({ error: "Unknown event type." }, { status: 400 });
  const slug = body.slug && getProject(body.slug) ? body.slug : null;
  const meta = body.meta && JSON.stringify(body.meta).length < 600 ? body.meta : null;
  await record(await visitorId(), body.type, slug, meta);
  return Response.json({ ok: true });
}
