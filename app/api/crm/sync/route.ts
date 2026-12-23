import { crmOn } from "@/lib/crm-queue";
import { queueAll, syncCrm } from "@/lib/crm";
import { hasJobKey } from "@/lib/validate";

/**
 * Run on a timer by scripts/sync-crm.mjs on the server itself, with JOB_KEY like the other jobs. It learns nothing but
 * counts. {"all": true} queues every lead that may be contacted, and with "dryRun" only counts them.
 */
export async function POST(req: Request) {
  if (!process.env.JOB_KEY) return Response.json({ error: "Scheduled jobs are not configured. Set JOB_KEY." }, { status: 503 });
  if (!hasJobKey(req)) return Response.json({ error: "The job key is missing or wrong." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { all?: unknown; dryRun?: unknown } | null;
  if (body?.all !== true) return Response.json(await syncCrm());
  if (!crmOn()) return Response.json({ error: "The CRM sync is off. Set CRM_SENDER." }, { status: 409 });
  return Response.json(await queueAll(body.dryRun !== false));
}
