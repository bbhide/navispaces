import { allProjects } from "./catalog";
import { q, tx, type Query } from "./db";
import { month, price, rupees, statusLabel } from "./format";
import { SITE } from "./site";
import type { Status, Tier } from "./types";
import { CannotSend, getSender, type Sender } from "./whatsapp";

/**
 * Price and possession alerts. Changes logged in catalogue_changes become rows in `alerts` for the buyers who
 * saved the project and ticked the alerts box, and the waiting rows are sent on WhatsApp within the limits below.
 */

/** The fields of catalogue_changes that send a message. Any writer of a price or a date must use these names. */
const PRICE_FIELDS = ["ratePerSqft", "priceMin", "priceMax"];
export const ALERT_FIELDS = [...PRICE_FIELDS, "possession"];

export const PER_BUYER_A_DAY = 2;
const ceiling = () => {
  const n = Number(process.env.ALERTS_DAILY_CEILING || 500);
  return Number.isFinite(n) ? n : 0; // a mistyped limit stops sending rather than removing the limit
};
/** Refusals for one buyer before an alert is dropped. Trouble that would meet everyone does not count. */
const MAX_ATTEMPTS = 3;
/** Sends in a row that may or may not have gone. Each is lost if it did not, so a run stops here. */
const MAX_UNSURE = 3;
const STALE_DAYS = 7;

const IST = 330 * 60_000;
const DAY = 24 * 60 * 60_000;

/** No message between 21:00 and 09:00 in India. */
export function quietHours(now: Date): boolean {
  const hour = Math.floor(((now.getTime() + IST) % DAY) / 3_600_000);
  return hour >= 21 || hour < 9;
}

const dayStart = (now: Date) => new Date(Math.floor((now.getTime() + IST) / DAY) * DAY - IST);

export type Changes = Record<string, { old: string | null; new: string | null }>;

const LABEL: Record<string, string> = {
  ratePerSqft: "Rate",
  priceMin: "Starting price",
  priceMax: "Highest price",
  possession: "Possession",
  status: "Status",
};

function valueText(field: string, v: string | null): string {
  if (!v) return "not known";
  if (field === "possession") return /^\d{4}-\d{2}/.test(v) ? month(v) : v;
  if (field === "status") return statusLabel(v as Status);
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  return field === "ratePerSqft" ? `${rupees(n)} per sq ft` : price(n);
}

/**
 * One line per field that ended somewhere other than where it started: "Possession: Jun 2028 to Dec 2028". A fact that
 * is merely no longer known is not news. An asking price is public only on a Full project, so elsewhere none is told.
 */
export function describeChanges(changes: Changes, tier: Tier): string[] {
  return Object.entries(changes)
    .filter(([field, c]) => c.new && (tier === "full" || !PRICE_FIELDS.includes(field)))
    .map(([field, c]) => ({ field, from: valueText(field, c.old), to: valueText(field, c.new) }))
    .filter((c) => c.from !== c.to)
    .map((c) => `${LABEL[c.field] ?? c.field}: ${c.from} to ${c.to}`);
}

/** Folds changes, oldest first, into the first old value and the last new one for each field. */
export function addChange(into: Changes, c: { field: string; old: string | null; new: string | null }): Changes {
  into[c.field] = { old: into[c.field] ? into[c.field].old : c.old, new: c.new };
  return into;
}

/** Reads the changes since the last run and queues one alert per buyer and project. Returns how many are new. */
export async function queueAlerts(): Promise<number> {
  return tx(async (run) => {
    // Waits for writers in flight, so no lower id can appear after the cursor has passed it.
    await run("lock table catalogue_changes in share mode");
    const [{ last_change_id: from }] = await run<{ last_change_id: number }>("select last_change_id from alert_cursor for update");
    const [{ upto }] = await run<{ upto: number }>("select coalesce(max(id), 0)::int as upto from catalogue_changes");
    if (upto <= from) return 0;
    const rows = await run<{ lead_id: string; project_id: number; field: string; old: string | null; new: string | null }>(
      // Where the old value is not known, the last one that was: a date that went missing and came back is no change.
      `select s.lead_id, c.project_id, c.field, c.new,
         coalesce(c.old, (select x.old from catalogue_changes x
           where x.project_id = c.project_id and x.field = c.field and x.id < c.id and x.old is not null order by x.id desc limit 1)) as old
       from catalogue_changes c
       join projects p on p.id = c.project_id and (p.tier = 'full' or c.field <> all($4::text[]))
       join saved_projects s on s.project_id = c.project_id and s.saved_at <= c.at
       join leads l on l.id = s.lead_id and l.consent_alerts
       where c.id > $1 and c.id <= $2 and c.field = any($3::text[]) order by c.id`,
      [from, upto, ALERT_FIELDS, PRICE_FIELDS],
    );
    let queued = 0;
    const groups = new Map<string, typeof rows>();
    for (const r of rows) {
      const key = `${r.lead_id} ${r.project_id}`;
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    for (const group of groups.values()) queued += await queueOne(run, group);
    await run("update alert_cursor set last_change_id = $1", [upto]);
    return queued;
  });
}

async function queueOne(run: Query, group: { lead_id: string; project_id: number; field: string; old: string | null; new: string | null }[]) {
  const { lead_id, project_id } = group[0];
  const [waiting] = await run<{ id: number; changes: Changes }>(
    "select id, changes from alerts where lead_id = $1 and project_id = $2 and status = 'pending' for update",
    [lead_id, project_id],
  );
  const changes = group.reduce(addChange, waiting?.changes ?? {});
  if (waiting) {
    await run("update alerts set changes = $2 where id = $1", [waiting.id, JSON.stringify(changes)]);
    return 0;
  }
  const known = Object.fromEntries(Object.entries(changes).filter(([, c]) => c.new));
  if (!Object.keys(known).length) return 0;
  await run("insert into alerts (lead_id, project_id, changes) values ($1, $2, $3)", [lead_id, project_id, JSON.stringify(known)]);
  return 1;
}

interface Pending {
  id: number;
  lead_id: string;
  project_id: number;
  changes: Changes;
  attempts: number;
  created_at: Date;
  phone: string;
  /** Alerts are on, and have not been switched off since this was queued. */
  consented: boolean;
  saved: boolean;
}

export interface SendResult {
  sent: number;
  skipped: number;
  /** Still waiting: quiet hours, a daily limit, a failed send or no sender. */
  held: number;
  /** Why the run stopped early, for the timer's output. */
  problem?: string;
}

/** `now` is asked again before each message, because a long run can go on into the quiet hours. A fixed time is for tests. */
export async function sendAlerts(now: Date | (() => Date) = () => new Date(), sender?: Sender | null): Promise<SendResult> {
  const clock = typeof now === "function" ? now : () => now;
  const pending = await q<Pending>(
    `select a.id, a.lead_id, a.project_id, a.changes, a.attempts, a.created_at, l.phone,
       l.consent_alerts and coalesce(l.consent_alerts_at <= a.created_at, true) as consented,
       exists (select 1 from saved_projects s where s.lead_id = a.lead_id and s.project_id = a.project_id) as saved
     from alerts a join leads l on l.id = a.lead_id where a.status = 'pending' order by a.created_at, a.id`,
  );
  const out: SendResult = { sent: 0, skipped: 0, held: 0 };
  if (!pending.length) return out;
  const stop = (problem: string, held: number) => {
    console.error(`alerts: STOPPED, ${problem}. The rest stay queued`);
    out.held += held;
    out.problem = problem;
    return out;
  };
  let send: Sender | null;
  try {
    send = sender === undefined ? getSender() : sender;
  } catch (e) {
    if (e instanceof CannotSend) return stop(e.message, pending.length);
    throw e;
  }
  const projects = new Map((await allProjects()).map((p) => [p.id, p]));
  if (!send) console.warn("alerts: NOT SENT, no WhatsApp sender is configured.");

  let unsure = 0;
  for (const [i, a] of pending.entries()) {
    const project = projects.get(a.project_id);
    const at = clock();
    const lines = project ? describeChanges(a.changes, project.tier) : [];
    const reason = !a.consented ? "alerts turned off"
      : !a.saved ? "no longer saved"
      : !project ? "project not listed"
      : !lines.length ? "changed back"
      : at.getTime() - a.created_at.getTime() > STALE_DAYS * DAY ? "too old"
      : null;
    if (reason) {
      await q("update alerts set status = 'skipped', reason = $2 where id = $1 and status = 'pending'", [a.id, reason]);
      out.skipped++;
      continue;
    }
    if (!send || quietHours(at) || !(await claim(a, at))) {
      out.held++;
      continue;
    }
    let answer: Awaited<ReturnType<Sender>>;
    try {
      answer = await send({ phone: a.phone, project: project!.name, changes: lines.join("; "), url: `${SITE.url}/projects/${project!.slug}` });
    } catch (e) {
      await putBack(a, false, false);
      return stop(e instanceof CannotSend ? e.message : `sending failed (${e instanceof Error ? e.name : "unknown"})`, pending.length - i);
    }
    unsure = answer === "unsure" ? unsure + 1 : 0;
    if (answer) {
      out.sent++;
      if (unsure >= MAX_UNSURE) return stop(`no clear answer from the provider ${MAX_UNSURE} times in a row`, pending.length - i - 1);
      continue;
    }
    const give = a.attempts + 1 >= MAX_ATTEMPTS;
    await putBack(a, true, give);
    if (give) out.skipped++;
    else out.held++;
  }
  return out;
}

/** Undoes a claim. `counts` uses up one attempt; `give` drops the alert. */
async function putBack(a: Pending, counts: boolean, give: boolean): Promise<void> {
  // A newer alert may have been queued for this project meanwhile; then this one is not put back.
  await q(
    `update alerts a set attempts = attempts + $5::int, sent_at = null,
       status = case when $2 or newer then 'skipped' else 'pending' end,
       reason = case when $2 or newer then 'send failed' end
     from (select exists (select 1 from alerts n where n.lead_id = $3 and n.project_id = $4 and n.status = 'pending') as newer) x
     where a.id = $1`,
    [a.id, give, a.lead_id, a.project_id, counts ? 1 : 0],
  );
}

/**
 * Marks the alert sent before it goes, so two runs cannot both send it: a crash loses a message rather than
 * repeating one. Refused when a daily limit is reached, or when the buyer has switched alerts off since the run
 * began: the next run then skips it.
 */
async function claim(a: Pending, now: Date): Promise<boolean> {
  return tx(async (run) => {
    await run("select id from leads where id = $1 for update", [a.lead_id]);
    const [n] = await run<{ buyer: number; project: number; everyone: number }>(
      `select count(*) filter (where lead_id = $1)::int as buyer,
         count(*) filter (where lead_id = $1 and project_id = $2)::int as project,
         count(*)::int as everyone
       from alerts where status = 'sent' and sent_at >= $3`,
      [a.lead_id, a.project_id, dayStart(now)],
    );
    if (n.project > 0 || n.buyer >= PER_BUYER_A_DAY || n.everyone >= ceiling()) return false;
    const [mine] = await run(
      `update alerts set status = 'sent', sent_at = $2 from leads l
       where alerts.id = $1 and alerts.status = 'pending' and l.id = alerts.lead_id
         and l.consent_alerts and coalesce(l.consent_alerts_at <= alerts.created_at, true)
       returning alerts.id`,
      [a.id, now],
    );
    return Boolean(mine);
  });
}

/** For the scheduled job. */
export async function runAlerts(now: Date | (() => Date) = () => new Date(), send?: Sender | null): Promise<SendResult & { queued: number }> {
  const queued = await queueAlerts();
  return { queued, ...(await sendAlerts(now, send)) };
}
