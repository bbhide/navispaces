import { z } from "zod";
import { removeProject, saveProject, savedSlugs } from "@/lib/saved";
import { currentLead, record, visitorId } from "@/lib/session";
import { readBody, refuseOtherOrigin } from "@/lib/validate";

const body = z.object({ slug: z.string().min(1).max(200) });
const signIn = () => Response.json({ error: "Sign in first." }, { status: 401 });

export async function GET() {
  const lead = await currentLead();
  if (!lead) return signIn();
  return Response.json({ slugs: await savedSlugs(lead.id) });
}

export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const { data, error } = await readBody(req, body);
  if (error) return error;
  const lead = await currentLead();
  if (!lead) return signIn();
  const done = await saveProject(lead.id, data.slug);
  if (done === "unknown") return Response.json({ error: "No such project." }, { status: 404 });
  // So the desk sees it. Saving again is not a new act of interest.
  if (done === "saved") await record(await visitorId(), "save", data.slug, null, lead.id);
  return Response.json({ slugs: await savedSlugs(lead.id) });
}

export async function DELETE(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  const { data, error } = await readBody(req, body);
  if (error) return error;
  const lead = await currentLead();
  if (!lead) return signIn();
  await removeProject(lead.id, data.slug);
  return Response.json({ slugs: await savedSlugs(lead.id) });
}
