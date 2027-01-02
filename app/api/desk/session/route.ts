import { clientAddress } from "@/lib/limits";
import { usesAccess } from "@/lib/staff";
import { signIn, signInBody, signOut } from "@/lib/staff-auth";
import { refuseOtherOrigin } from "@/lib/validate";
import { privateJson } from "@/lib/session";

/** Signs a staff member in with their email and password. */
export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  if (usesAccess()) return privateJson({ error: "Staff sign in through Cloudflare Access here." }, 404);
  const body = signInBody.safeParse(await req.json().catch(() => null));
  if (!body.success) return privateJson({ error: "Enter your email and password." }, 400);
  const r = await signIn(body.data, clientAddress(req));
  return r.ok ? privateJson({ ok: true }) : privateJson({ error: r.error }, r.status);
}

export async function DELETE(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  await signOut();
  return privateJson({ ok: true });
}
