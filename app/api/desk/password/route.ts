import { usesAccess } from "@/lib/staff";
import { choosePassword, choosePasswordBody } from "@/lib/staff-auth";
import { refuseOtherOrigin } from "@/lib/validate";
import { privateJson } from "@/lib/session";

/** Chooses a password with the one-time link an admin made. */
export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  if (usesAccess()) return privateJson({ error: "Staff sign in through Cloudflare Access here." }, 404);
  const body = choosePasswordBody.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    const issue = body.error.issues[0];
    return privateJson({ error: issue?.path[0] === "password" ? issue.message : "This link is not complete. Open it again from the message." }, 400);
  }
  const r = await choosePassword(body.data);
  return r.ok ? privateJson({ ok: true }) : privateJson({ error: r.error }, r.status);
}
