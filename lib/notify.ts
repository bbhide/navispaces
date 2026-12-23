import { projectName } from "./catalog";
import { q, tx } from "./db";
import { SITE } from "./site";

/** Messages to sales about callback requests. They carry a link to the desk, never the buyer's number. */
export interface Message {
  to: string;
  subject: string;
  text: string;
}
/** Resolves to true only when the message has really been handed over. */
export type Sender = (m: Message) => Promise<boolean>;

/**
 * Any provider that takes a JSON post of {from, to, subject, text} with a bearer key. Resend does
 * (https://api.resend.com/emails); MSG91's email does not. Checked against a local stand-in only.
 * Until EMAIL_API_URL, EMAIL_API_KEY and EMAIL_FROM are set nothing is sent, the request stays marked as unsent, and
 * the escalation job tries again on every run. After a time-out that can mean a second email to staff, which is
 * better than none.
 */
export const sendEmail: Sender = async (m) => {
  const { EMAIL_API_URL: url, EMAIL_API_KEY: key, EMAIL_FROM: from } = process.env;
  if (!url || !key || !from) {
    console.warn(`notify: NOT SENT, no email provider is configured: ${m.subject}`);
    return false;
  }
  const res = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: m.to, subject: m.subject, text: m.text }),
    signal: AbortSignal.timeout(10_000),
  });
  // Some providers say no with a 200 and an error in the body. Some say yes with no body at all.
  const reply = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const refused = Boolean(reply?.error) || reply?.success === false || reply?.hasError === true;
  if (res.ok && !refused) return true;
  // Resend names the error in `name`. Its message is left out: it can repeat an address.
  const name = /^[a-z_]{1,40}$/.test(String(reply?.name)) ? `, ${reply!.name}` : "";
  console.error(`notify: the email provider did not take the message (HTTP ${res.status}${name})`);
  return false;
};

const senders: Record<string, Sender> = {
  async log(m) {
    console.log(`notify (not sent, development only) to ${m.to}: ${m.subject}`);
    return true;
  },
  email: sendEmail,
};

function sender(): Sender {
  const name = process.env.NOTIFY_SENDER || (process.env.NODE_ENV === "production" ? "email" : "log");
  return senders[name] ?? senders.email;
}

/** True if at least one person was reached. One failure does not stop the others. */
async function sendAll(to: string[], subject: string, text: string, send: Sender): Promise<boolean> {
  const sent = await Promise.all(
    to.map((address) =>
      send({ to: address, subject, text }).catch((e) => {
        console.error("notify: sending failed", e instanceof Error ? e.message : e);
        return false;
      }),
    ),
  );
  return sent.some(Boolean);
}

interface Request {
  id: number;
  lead_id: string;
  slug: string | null;
  channel: string;
  requested_at: Date;
}

const admins = async () =>
  (await q<{ email: string }>("select email from staff where role = 'admin' and active order by id")).map((r) => r.email);

async function words(r: Request) {
  const project = await projectName(r.slug);
  return {
    what: `${r.channel === "whatsapp" ? "a WhatsApp chat" : "a call back"}${project ? ` about ${project}` : ""}`,
    link: `${SITE.url}/desk?lead=${encodeURIComponent(r.lead_id)}`,
  };
}

/** Tells the lead's owner, or every admin if nobody active owns it. */
async function announce(r: Request, send: Sender): Promise<boolean> {
  const [owner] = await q<{ email: string }>(
    "select s.email from leads l join staff s on s.id = l.owner_id where l.id = $1 and s.active",
    [r.lead_id],
  );
  const { what, link } = await words(r);
  const ok = await sendAll(
    owner ? [owner.email] : await admins(),
    `A buyer asked for ${what}`,
    `A buyer has just asked for ${what}.\n\nOpen the lead: ${link}\n\nIf nobody answers within 30 minutes in working hours, the admins are told.`,
    send,
  );
  if (ok) await q("update callback_requests set notified_at = now() where id = $1", [r.id]);
  return ok;
}

/**
 * Call after a callback event has been recorded. It never throws: a failed alert must not fail the buyer's request.
 * Asking again while the last request is still waiting sends nothing new and does not restart the 30 minutes.
 */
export async function notifyCallback(leadId: string, send: Sender = sender()): Promise<void> {
  try {
    const request = await tx(async (run) => {
      const [lead] = await run("select id from leads where id = $1 for update", [leadId]);
      if (!lead) return null;
      const [open] = await run("select id from callback_requests where lead_id = $1 and answered_at is null", [leadId]);
      if (open) return null;
      const [last] = await run<{ slug: string | null; channel: string | null }>(
        `select e.slug, e.meta->>'channel' as channel from events e join visitors v on v.id = e.visitor_id
         where v.lead_id = $1 and e.type = 'callback' order by e.created_at desc, e.id desc limit 1`,
        [leadId],
      );
      const [row] = await run<Request>(
        "insert into callback_requests (lead_id, slug, channel) values ($1, $2, $3) returning id, lead_id, slug, channel, requested_at",
        [leadId, last?.slug ?? null, last?.channel ?? "call"],
      );
      return row;
    });
    if (request) await announce(request, send);
  } catch (e) {
    console.error("notify: callback alert failed", e instanceof Error ? e.message : e);
  }
}

/** Sales have dealt with the lead: the number was opened, its status changed or a note was added. */
export async function callbackAnswered(leadId: string, run: typeof q = q): Promise<void> {
  await run("update callback_requests set answered_at = now() where lead_id = $1 and answered_at is null", [leadId]);
}

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const IST = 330 * MIN; // India has one time zone and no daylight saving
const OPENS = 10 * 60 * MIN;
const CLOSES = 19 * 60 * MIN;
export const ESCALATE_AFTER_MIN = 30;

/** Minutes between two moments that fall between 10:00 and 19:00 in India, any day of the week. */
export function workingMinutes(from: Date, to: Date): number {
  const a = from.getTime() + IST;
  const b = to.getTime() + IST;
  let total = 0;
  for (let day = Math.floor(a / DAY) * DAY; day < b; day += DAY) {
    total += Math.max(0, Math.min(b, day + CLOSES) - Math.max(a, day + OPENS));
  }
  return total / MIN;
}

/**
 * For a scheduled job, every five minutes. Tells the admins once about each request left unanswered for 30 working
 * minutes, and retries first alerts that could not be sent. Returns how many were escalated.
 */
export async function escalateCallbacks(now = new Date(), send: Sender = sender()): Promise<number> {
  const open = await q<Request & { notified_at: Date | null }>(
    `select id, lead_id, slug, channel, requested_at, notified_at from callback_requests
     where answered_at is null and escalated_at is null order by requested_at`,
  );
  const clock = (now.getTime() + IST) % DAY;
  const working = clock >= OPENS && clock < CLOSES;
  let count = 0;
  for (const r of open) {
    if (!working || workingMinutes(r.requested_at, now) < ESCALATE_AFTER_MIN) {
      if (!r.notified_at) await announce(r, send);
      continue;
    }
    // Claimed before sending, so two runs at once cannot both send it.
    const [mine] = await q(
      "update callback_requests set escalated_at = now() where id = $1 and escalated_at is null and answered_at is null returning id",
      [r.id],
    );
    if (!mine) continue;
    const { what, link } = await words(r);
    const ok = await sendAll(
      await admins(),
      `Still waiting: a buyer asked for ${what}`,
      `Nobody has answered a buyer who asked for ${what} more than ${ESCALATE_AFTER_MIN} working minutes ago.\n\nOpen the lead: ${link}`,
      send,
    );
    if (ok) count++;
    else await q("update callback_requests set escalated_at = null where id = $1", [r.id]);
  }
  return count;
}
