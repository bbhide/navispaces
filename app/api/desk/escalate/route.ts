import { createHash, timingSafeEqual } from "node:crypto";
import { escalateCallbacks } from "@/lib/notify";

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * Run every five minutes by scripts/escalate.mjs on the server itself. A timer is not a person, so it carries
 * JOB_KEY instead of a staff sign-in. It can only trigger the check, and it learns nothing but a count.
 */
export async function POST(req: Request) {
  const key = process.env.JOB_KEY;
  if (!key) return Response.json({ error: "Scheduled jobs are not configured. Set JOB_KEY." }, { status: 503 });
  if (!timingSafeEqual(digest(req.headers.get("x-job-key") ?? ""), digest(key)))
    return Response.json({ error: "The job key is missing or wrong." }, { status: 401 });
  return Response.json({ escalated: await escalateCallbacks() });
}
