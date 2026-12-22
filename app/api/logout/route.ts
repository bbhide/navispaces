import { endSession } from "@/lib/session";
import { refuseOtherOrigin } from "@/lib/validate";

export async function POST(req: Request) {
  const refused = refuseOtherOrigin(req);
  if (refused) return refused;
  await endSession();
  return Response.json({ ok: true });
}
