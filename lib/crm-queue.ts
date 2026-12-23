import type { Query } from "./db";

/**
 * Queues leads for the customer's CRM. lib/crm.ts sends them. Kept apart because the session and the score call this,
 * and the sender needs both of them.
 */

/** CRM_SENDER: `telecrm`, or `log` (development). Unset: no sync, and nothing is queued. */
export const crmOn = (): boolean => Boolean(process.env.CRM_SENDER?.trim());

export type CrmReason = "verified" | "callback" | "cost_sheet" | "consent" | "score" | "backfill" | "stop";

/** What an event of this type means for the CRM, for those that queue by themselves. */
export const CRM_EVENTS: Record<string, CrmReason | undefined> = { login: "verified", callback: "callback", cost_sheet: "cost_sheet" };

/** For after `insert into crm_sync ... `. A lead already waiting keeps its time and its tries, so many events make one send. */
export const QUEUE_AGAIN = `on conflict (lead_id) do update set status = 'pending', reason = excluded.reason, version = crm_sync.version + 1,
  attempts = case when crm_sync.status = 'pending' then crm_sync.attempts else 0 end,
  next_try_at = case when crm_sync.status = 'pending' then crm_sync.next_try_at else excluded.next_try_at end`;

/** Pass the `q` of a `tx()` so the change and its place in the queue are saved together. */
export async function queueCrm(run: Query, leadId: string, reason: CrmReason): Promise<void> {
  if (!crmOn()) return;
  await run(`insert into crm_sync (lead_id, reason) select id, $2 from leads where id = $1 and not is_sample ${QUEUE_AGAIN}`, [leadId, reason]);
}
