import { endSession, forgetVisitor, privateJson } from "@/lib/session";
import { refuseOtherOrigin } from "@/lib/validate";

export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  await endSession();
  // The next person on this device is a new visitor. The old id stays with the buyer who signed out.
  await forgetVisitor();
  return privateJson({ ok: true });
}
