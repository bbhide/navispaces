import { createHash } from "node:crypto";
import { audit } from "./audit";
import { projectName } from "./catalog";
import { crmOn, QUEUE_AGAIN } from "./crm-queue";
import { q, tx } from "./db";
import { interestByProject } from "./interest";
import { CONTACT_WINDOW_DAYS, contactRefusal, rescoreLead, type ContactFacts } from "./score";
import { SITE } from "./site";
import { CrmStopped, crmName, fieldMap, getCrmSender, indiaTime, toFields, type CrmLead, type CrmSender, type Facts } from "./telecrm";

/**
 * Sends leads to the customer's CRM, for a timer every two minutes. Only leads that sales may contact go. One that
 * went, and then withdrew their consent, gets one last update that says so, then nothing. When the seven-day window
 * closes nothing more is sent, and the CRM is not told to stop: the owner's decision of 23 December 2026. The
 * consent field they already hold says until when the lead may be contacted.
 */

/** Refusals of one lead before it is given up. Trouble that would meet every lead does not count. */
const MAX_ATTEMPTS = 3;
/** This many leads refused in a row is not about the leads. */
const MAX_REFUSED = 5;
/** Every two minutes this is at most 6,000 an hour. TeleCRM allows 18,000 for one token. */
const MOST_IN_A_RUN = 200;
/** The timer's script waits five minutes for its answer. */
const RUN_MS = 4 * 60_000;

const WINDOW = `make_interval(days => ${CONTACT_WINDOW_DAYS})`;
const MAY_CONTACT = `l.consent_contact and l.last_enquiry_at > now() - ${WINDOW} and not l.is_sample`;

interface Claimed extends ContactFacts {
  lead_id: string;
  phone: string;
  created_at: Date;
  last_seen_at: Date | null;
  score: number;
  score_reasons: { label: string; points: number }[];
  version: number;
  attempts: number;
  first_sent_at: Date | null;
  stopped: boolean;
  payload_hash: string | null;
  last_event_id: number;
}

/**
 * Takes one waiting lead for five minutes, so two runs cannot both send it. Whether they may be contacted is read
 * here, under the lead's lock. Null when there is nothing to send.
 */
async function claim(id: string): Promise<Claimed | null> {
  return tx(async (run) => {
    await run("select id from leads where id = $1 for update", [id]);
    const [c] = await run<Claimed>(
      `select l.id as lead_id, l.phone, l.created_at, l.last_seen_at, l.score, l.score_reasons, l.consent_contact, l.last_enquiry_at,
         c.version, c.attempts, c.first_sent_at, c.stopped, c.payload_hash, c.last_event_id
       from crm_sync c join leads l on l.id = c.lead_id
       where c.lead_id = $1 and c.status = 'pending' and c.next_try_at <= now() and not l.is_sample`,
      [id],
    );
    if (!c) return null;
    // Only a withdrawal, of a lead the CRM holds and has not been told about, is still sent.
    const refusal = contactRefusal(c);
    if (refusal && (refusal.reason !== "no_consent" || !c.first_sent_at || c.stopped)) {
      await run("update crm_sync set status = $2, last_error = null where lead_id = $1", [id, c.first_sent_at ? "sent" : "skipped"]);
      return null;
    }
    await run("update crm_sync set next_try_at = now() + interval '5 minutes' where lead_id = $1", [id]);
    return c;
  });
}

/** What the CRM is told when they may no longer be contacted. Nothing about what they looked at. */
const stopFacts = (phone: string, why: string): Facts => ({ phone, doNotContact: true, consent: `Do not contact. ${why}` });

/** The lead as the CRM should have it now, and the newest event it covers. */
async function describe(c: Claimed): Promise<CrmLead & { upto: number }> {
  const events = await q<{ id: number; type: string; slug: string | null; meta: Record<string, unknown> | null; created_at: Date }>(
    `select e.id, e.type, e.slug, e.meta, e.created_at from events e join visitors v on v.id = e.visitor_id
     where v.lead_id = $1 order by e.id`,
    [c.lead_id],
  );
  const upto = events.at(-1)?.id ?? 0;
  // claim() lets a refused lead through only for a withdrawal.
  if (contactRefusal(c)) return { facts: stopFacts(c.phone, "They withdrew their consent."), upto };

  const names: string[] = [];
  let top: string | undefined;
  for (const i of interestByProject(events.map((e) => ({ type: e.type, slug: e.slug, meta: e.meta, at: e.created_at.toISOString() })))) {
    const name = await projectName(i.slug);
    if (!name) continue;
    names.push(name);
    top ??= i.level;
  }
  const callback = events.findLast((e) => e.type === "callback");
  const asked: string[] = [];
  for (const e of events) {
    if (e.id <= c.last_event_id || (e.type !== "callback" && e.type !== "cost_sheet")) continue;
    const about = await projectName(e.slug);
    const what = e.type === "cost_sheet" ? "Downloaded a cost sheet" : e.meta?.channel === "whatsapp" ? "Asked for a WhatsApp chat" : "Asked for a call back";
    asked.push(about ? `${what} for ${about}` : what);
  }
  const until = new Date(new Date(c.last_enquiry_at!).getTime() + CONTACT_WINDOW_DAYS * 864e5);
  return {
    upto,
    note: [...new Set(asked)].slice(-5).join(". ") || undefined,
    facts: {
      phone: c.phone,
      score: c.score,
      reasons: c.score_reasons.map((r) => `${r.label} (+${r.points})`).join("; "),
      topProject: names[0],
      interest: top,
      projects: names,
      lastSeen: c.last_seen_at ?? c.created_at,
      verified: c.created_at,
      callback: Boolean(callback),
      callbackProject: (callback && (await projectName(callback.slug))) ?? undefined,
      costSheet: events.some((e) => e.type === "cost_sheet"),
      consent: `Can be contacted until ${indiaTime(until)}`,
      // Only to undo our own "do not contact". Otherwise the box is theirs: their team may have ticked it.
      doNotContact: c.stopped ? false : undefined,
      link: `${SITE.url}/desk?lead=${encodeURIComponent(c.lead_id)}`,
      source: SITE.name,
    },
  };
}

/** Of what would be sent, without the last visit: a visit that changes nothing else is no reason to send. */
function hashOf(lead: CrmLead): string {
  const facts = { ...lead.facts, lastSeen: undefined, doNotContact: undefined };
  return createHash("sha256").update(JSON.stringify(toFields(facts, fieldMap()))).digest("hex");
}

/** Leaves the lead waiting if it was queued again meanwhile. Whoever has it open on the desk sees the new state. */
async function finish(c: Claimed, status: "sent" | "failed", set: { sent?: boolean; stop?: boolean; hash?: string | null; id?: string | null; upto?: number; error?: string }) {
  await tx(async (run) => {
    const [lead] = await run("update leads set changed_at = clock_timestamp() where id = $1 returning id", [c.lead_id]);
    if (!lead) return; // they deleted their data during the send
    await run(
      `update crm_sync set status = case when version = $2 then $3 else 'pending' end,
         next_try_at = case when version = $2 then next_try_at else now() + interval '1 minute' end,
         attempts = 0, last_error = $4, stopped = case when $5::boolean then $6::boolean else stopped end,
         payload_hash = case when $5::boolean then $7 else payload_hash end, crm_lead_id = coalesce($8, crm_lead_id),
         last_event_id = greatest(last_event_id, $9::bigint),
         reason = case when $3 = 'failed' and $6::boolean and version = $2 then 'stop' else reason end,
         last_sent_at = case when $5::boolean then now() else last_sent_at end
       where lead_id = $1`,
      [c.lead_id, c.version, status, set.error ?? null, set.sent ?? false, set.stop ?? false, set.hash ?? null, set.id ?? null, set.upto ?? 0],
    );
    if (set.sent) await firstSend(run, c.lead_id);
  });
}

/** Giving a number to another company is recorded once for each lead. */
async function firstSend(run: typeof q, leadId: string): Promise<void> {
  const [first] = await run("update crm_sync set first_sent_at = now() where lead_id = $1 and first_sent_at is null returning lead_id", [leadId]);
  if (first) await audit({ email: "system" }, "crm_first_send", `lead:${leadId}`, { to: crmName() }, run);
}

export interface SyncResult {
  sent: number;
  /** Told not to contact them any more. Counted in `sent` too. */
  stopped: number;
  /** Refused this time. */
  refused: number;
  waiting: number;
  /** The sync is switched off. */
  off?: boolean;
  /** Why the run stopped early, for the timer's output. */
  problem?: string;
}

export async function syncCrm(sender?: CrmSender): Promise<SyncResult> {
  const out: SyncResult = { sent: 0, stopped: 0, refused: 0, waiting: 0 };
  if (!crmOn()) return { ...out, off: true };
  const done = async (problem?: string) => {
    const [{ n }] = await q<{ n: number }>("select count(*)::int as n from crm_sync where status = 'pending'");
    if (problem) console.error(`crm: STOPPED, ${problem}. The rest stay queued`);
    return { ...out, waiting: n, ...(problem && { problem }) };
  };
  // A withdrawal queues itself. This catches one that did not, so the CRM is always told.
  await q(
    `update crm_sync c set status = 'pending', reason = 'stop', version = version + 1, attempts = 0, next_try_at = now() from leads l
     where l.id = c.lead_id and c.first_sent_at is not null and not c.stopped and c.status <> 'pending'
       and not (c.status = 'failed' and c.reason = 'stop') and not coalesce(l.consent_contact, false)`,
  );
  const due = await q<{ lead_id: string; scored: boolean }>(
    `select c.lead_id, l.scored_at is not null as scored from crm_sync c join leads l on l.id = c.lead_id
     where c.status = 'pending' and c.next_try_at <= now() order by c.next_try_at, c.lead_id limit $1`,
    [MOST_IN_A_RUN],
  );
  if (!due.length) return done();
  let send: CrmSender;
  try {
    fieldMap();
    send = sender ?? getCrmSender();
  } catch (e) {
    if (e instanceof CrmStopped) return done(e.message);
    throw e;
  }

  const end = Date.now() + RUN_MS;
  let inARow = 0;
  for (const { lead_id, scored } of due) {
    if (Date.now() > end) break;
    if (!scored) await rescoreLead(lead_id);
    const c = await claim(lead_id);
    if (!c) continue;
    const lead = await describe(c);
    const stop = lead.facts.doNotContact === true;
    const hash = stop ? null : hashOf(lead);
    if (hash && hash === c.payload_hash && !c.stopped && !lead.note) {
      await finish(c, "sent", {});
      continue;
    }
    let answer: Awaited<ReturnType<CrmSender>>;
    try {
      answer = await send(lead);
    } catch (e) {
      const known = e instanceof CrmStopped ? e : new CrmStopped(`sending failed (${e instanceof Error ? e.name : "unknown"})`, "failed", true);
      await tx(async (run) => {
        // After a time-out the same facts can safely go again, but a second timeline entry would show twice.
        await run(
          "update crm_sync set last_error = $2, next_try_at = now() + interval '1 minute', last_event_id = case when $3::boolean then greatest(last_event_id, $4::bigint) else last_event_id end where lead_id = $1",
          [lead_id, known.code, known.maybe, lead.upto],
        );
        if (known.maybe) await firstSend(run, lead_id);
      });
      return done(known.message);
    }
    if ("refused" in answer) {
      out.refused++;
      const give = c.attempts + 1 >= MAX_ATTEMPTS;
      console.error(`crm: TeleCRM refused one lead (${answer.refused})${give ? ". Given up" : ""}`);
      if (give) await finish(c, "failed", { error: answer.refused, stop });
      else
        await q("update crm_sync set attempts = attempts + 1, last_error = $2, next_try_at = now() + interval '10 minutes' where lead_id = $1", [lead_id, answer.refused]);
      if (++inARow >= MAX_REFUSED) return done(`TeleCRM refused ${MAX_REFUSED} leads in a row (${answer.refused})`);
      continue;
    }
    inARow = 0;
    await finish(c, "sent", { sent: true, stop, hash, id: answer.id, upto: lead.upto });
    out.sent++;
    if (stop) out.stopped++;
  }
  return done();
}

/** Queues every lead that may be contacted now, for the day the sync is first switched on. One already up to date is not sent again. */
export async function queueAll(dryRun: boolean): Promise<{ contactable: number; queued: number }> {
  const [n] = await q<{ contactable: number; queued: number }>(
    `select count(*)::int as contactable, (count(*) filter (where c.status is distinct from 'pending'))::int as queued
     from leads l left join crm_sync c on c.lead_id = l.id where ${MAY_CONTACT}`,
  );
  if (!dryRun)
    await q(`insert into crm_sync (lead_id, reason, next_try_at) select l.id, 'backfill', now() from leads l
             where ${MAY_CONTACT} and not exists (select 1 from crm_sync c where c.lead_id = l.id and c.status = 'pending') ${QUEUE_AGAIN}`);
  return n;
}

/** Whether the CRM must be told when this buyer deletes their data. Ask before the lead is deleted. */
export async function crmHolds(leadId: string): Promise<boolean> {
  if (!crmOn()) return false;
  const [row] = await q("select 1 from crm_sync where lead_id = $1 and first_sent_at is not null and not stopped", [leadId]);
  return Boolean(row);
}

/** One try, straight away, because their number is not kept to try again. It never throws. */
export async function tellDeleted(leadId: string, phone: string): Promise<void> {
  try {
    const answer = await getCrmSender()({ facts: stopFacts(phone, "They deleted their data on our site.") });
    if ("refused" in answer) throw new CrmStopped(`TeleCRM refused it (${answer.refused})`, answer.refused);
  } catch (e) {
    // The id is in the desk link that TeleCRM holds, so the lead can be found there by hand.
    console.error(`crm: NOT TOLD that lead ${leadId} deleted their data: ${e instanceof CrmStopped ? e.message : "sending failed"}. Mark them there by hand`);
  }
}

const WHY: Record<string, string> = {
  key: "TeleCRM did not accept our key",
  limit: "TeleCRM's hourly limit was reached",
  unreachable: "TeleCRM could not be reached",
  no_answer: "TeleCRM did not answer",
  unreadable: "TeleCRM's answer was not clear",
  settings: "a setting is wrong",
};

export interface CrmState {
  text: string;
  /** When it was last sent, if that is part of the line. */
  at?: string;
}

/** The desk's one line about the sync, or null when it is off and for sample leads. */
export async function crmState(leadId: string, lead: ContactFacts & { is_sample: boolean }): Promise<CrmState | null> {
  if (!crmOn() || lead.is_sample) return null;
  const [c] = await q<{ status: string; last_sent_at: Date | null; first_sent_at: Date | null; stopped: boolean; last_error: string | null }>(
    "select status, last_sent_at, first_sent_at, stopped, last_error from crm_sync where lead_id = $1",
    [leadId],
  );
  const name = crmName();
  const refusal = contactRefusal(lead);
  const withdrew = refusal?.reason === "no_consent";
  if (refusal && !c?.first_sent_at)
    return { text: withdrew ? "Not sent: do not contact" : "Not sent: the seven-day window has closed" };
  if (!c) return { text: `Not sent to ${name} yet` };
  const at = c.last_sent_at?.toISOString();
  if (c.status === "failed")
    return { text: `Failed: ${name} refused ${withdrew ? "the update that they must not be contacted. Mark it there by hand" : "this lead"} (${c.last_error})` };
  if (refusal && c.stopped) return { text: `${name} told not to contact them`, at };
  // Their window closed. The CRM keeps the lead as it was last sent.
  if (refusal && !withdrew) return { text: `Sent to ${name}. No more updates: the seven-day window has closed`, at };
  if (c.status === "pending" || withdrew) {
    const waiting = withdrew ? `Waiting to tell ${name} not to contact them` : "Waiting to send";
    return { text: c.last_error ? `${waiting}. The last try failed: ${WHY[c.last_error] ?? `${name} refused it (${c.last_error})`}` : waiting };
  }
  return { text: `Sent to ${name}`, at };
}
