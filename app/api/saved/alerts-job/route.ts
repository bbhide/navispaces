import { createHash, timingSafeEqual } from "node:crypto";
import { runAlerts } from "@/lib/alerts";

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * Run on a timer by scripts/send-alerts.mjs on the server itself. Like the escalation job it carries JOB_KEY, and
 * learns nothing but counts.
 */
export async function POST(req: Request) {
  const key = process.env.JOB_KEY;
  if (!key) return Response.json({ error: "Scheduled jobs are not configured. Set JOB_KEY." }, { status: 503 });
  if (!timingSafeEqual(digest(req.headers.get("x-job-key") ?? ""), digest(key)))
    return Response.json({ error: "The job key is missing or wrong." }, { status: 401 });
  return Response.json(await runAlerts());
}
