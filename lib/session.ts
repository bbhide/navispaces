import { cookies } from "next/headers";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { CRM_EVENTS, queueCrm } from "./crm-queue";
import { q, tx, type Query as Q } from "./db";
import { indiaDay } from "./format";
import { READING_CAP_SECONDS } from "./interest";
import { rescoreLead } from "./score";

const DAY = 60 * 60 * 24;
const SESSION_DAYS = 60;
const SECURE = process.env.NODE_ENV === "production";
const COOKIE = { httpOnly: true, sameSite: "lax" as const, path: "/", secure: SECURE };
/** Browsers accept a __Host- cookie only over https, so plain http in development uses a bare name. */
export const SESSION_COOKIE = SECURE ? "__Host-sid" : "sid";
/** Marks the browser that asked for a sign-in code. */
const CHALLENGE_COOKIE = SECURE ? "__Host-otp" : "otp";
/** Longer than a code and the lock after it together (lib/limits.ts), so waiting does not lose the lock. */
const CHALLENGE_MINUTES = 30;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export interface Lead {
  id: string;
  phone: string;
  consent_contact: boolean;
  consent_alerts: boolean;
  last_enquiry_at: string | null;
}

/** Only the hash is stored, so a copy of the database does not let anyone sign in. */
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** The anonymous id this browser already carries, if any. */
export async function knownVisitor(): Promise<string | null> {
  const id = (await cookies()).get("vid")?.value;
  return id && UUID.test(id) ? id : null;
}

/**
 * Every browser gets an anonymous id, so what it did before signing in can be joined to the lead afterwards.
 * The visitor row itself is written by the first event.
 */
export async function visitorId(): Promise<string> {
  return (await knownVisitor()) ?? newVisitor();
}

export async function newVisitor(): Promise<string> {
  const id = randomUUID();
  (await cookies()).set("vid", id, { ...COOKIE, maxAge: 365 * DAY });
  return id;
}

export async function forgetVisitor() {
  (await cookies()).delete("vid");
}

/** The random value this browser was given when it last asked for a code, if it still has it. */
export async function knownChallenge(): Promise<string | null> {
  return (await cookies()).get(CHALLENGE_COOKIE)?.value || null;
}

/** Kept from one request to the next, so a resend is known to come from the same browser. */
export async function setChallenge(value: string) {
  (await cookies()).set(CHALLENGE_COOKIE, value, { ...COOKIE, maxAge: CHALLENGE_MINUTES * 60 });
}

export async function forgetChallenge() {
  (await cookies()).set(CHALLENGE_COOKIE, "", { ...COOKIE, maxAge: 0 });
}

export async function setSessionCookie(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, { ...COOKIE, maxAge: SESSION_DAYS * DAY });
}

export async function currentLead(): Promise<Lead | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const hash = hashToken(token);
  const [row] = await q<Lead & { stale: boolean }>(
    `select l.id, l.phone, l.consent_contact, l.consent_alerts, l.last_enquiry_at,
       s.expires_at < now() + make_interval(days => $2) as stale
     from sessions s join leads l on l.id = s.lead_id where s.token = $1 and s.expires_at > now()`,
    [hash, SESSION_DAYS - 1],
  );
  if (!row) return null;
  const { stale, ...lead } = row;
  // Renewed on use, at most once a day.
  if (stale) {
    await q("update sessions set expires_at = now() + make_interval(days => $2) where token = $1", [hash, SESSION_DAYS]);
    // A page render may read cookies but not set them; the next API call renews the cookie instead.
    await setSessionCookie(token).catch(() => {});
  }
  return lead;
}

/** Writes the session with the caller's `q`. The cookie goes out separately, once the transaction has held. */
export async function createSession(q: Q, leadId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await q("insert into sessions (token, lead_id, expires_at) values ($1, $2, now() + make_interval(days => $3))", [
    hashToken(token),
    leadId,
    SESSION_DAYS,
  ]);
  return token;
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await q("delete from sessions where token = $1", [hashToken(token)]);
  // Not jar.delete(): browsers ignore a change to a __Host- cookie that is not marked secure.
  jar.set(SESSION_COOKIE, "", { ...COOKIE, maxAge: 0 });
}

/** Writes the visitor row if this is its first event, joins it to the lead when one is given, then adds the event. */
export async function insertEvent(
  q: Q,
  visitor: string,
  type: string,
  slug: string | null,
  meta: unknown,
  leadId: string | null,
): Promise<string | null> {
  const [{ lead_id }] = await q<{ lead_id: string | null }>(
    `insert into visitors (id, lead_id) values ($1, $2)
     on conflict (id) do update set lead_id = coalesce(visitors.lead_id, excluded.lead_id)
     returning lead_id`,
    [visitor, leadId],
  );
  await q("insert into events (visitor_id, type, slug, meta) values ($1, $2, $3, $4)", [
    visitor,
    type,
    slug,
    meta ? JSON.stringify(meta) : null,
  ]);
  const forCrm = CRM_EVENTS[type];
  if (lead_id && forCrm) await queueCrm(q, lead_id, forCrm);
  return lead_id;
}

/** Records one thing a visitor did. Pass `leadId` where the buyer is signed in, so it reaches their record. */
export async function record(
  visitor: string,
  type: string,
  slug: string | null = null,
  meta: unknown = null,
  leadId: string | null = null,
) {
  const lead = await insertEvent(q, visitor, type, slug, meta, leadId);
  if (lead) await rescore(lead);
}

/**
 * Adds reading time. One browser's day on one project is one row that grows, up to the cap, so a long read neither
 * fills the timeline nor uses up the day's events. The row carries the time of the latest piece.
 */
export async function recordReading(visitor: string, slug: string, seconds: number) {
  const lead = await tx(async (run) => {
    // Two tabs sending at once must not both start the day's row.
    await run("select pg_advisory_xact_lock(hashtext($1))", [`${visitor} ${slug}`]);
    const [today] = await run<{ id: number; seconds: number; lead_id: string | null }>(
      `select e.id, (e.meta->>'seconds')::int as seconds, v.lead_id from events e join visitors v on v.id = e.visitor_id
       where e.visitor_id = $1 and e.type = 'dwell' and e.slug = $2 and e.created_at >= $3::timestamptz
       order by e.id desc limit 1`,
      [visitor, slug, `${indiaDay()}T00:00:00+05:30`],
    );
    if (!today) return insertEvent(run, visitor, "dwell", slug, { seconds }, null);
    if (today.seconds >= READING_CAP_SECONDS) return null;
    const total = Math.min(READING_CAP_SECONDS, today.seconds + seconds);
    await run("update events set meta = $2, created_at = now() where id = $1", [today.id, JSON.stringify({ seconds: total })]);
    return today.lead_id;
  });
  if (lead) await rescore(lead);
}

/** The score is a convenience for sales. Failing to update it must not fail what the buyer was doing. */
export async function rescore(leadId: string) {
  try {
    await rescoreLead(leadId);
  } catch (err) {
    console.error("rescoreLead failed", err);
  }
}

/** For every reply that depends on who is signed in: no cache may keep it, in the browser or on the way. */
export function privateJson(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
}

/** Accepts 98765 43210, +91 98765 43210, 09876543210. Returns ten digits or null. */
export function normalisePhone(input: string): string | null {
  let d = String(input ?? "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export function maskPhone(p: string): string {
  return `${p.slice(0, 2)}xxxxxx${p.slice(-2)}`;
}

export const CONSENT_WORDING = {
  contact: "Call or WhatsApp me about projects I view.",
  alerts: "Send me price and possession alerts.",
};

/**
 * Applies the boxes the buyer changed and logs only those that differ from what is stored.
 * `undefined` means untouched. Must run inside `tx()`.
 */
export async function changeConsent(q: Q, leadId: string, want: { contact?: boolean; alerts?: boolean }) {
  const [now] = await q<{ contact: boolean; alerts: boolean }>(
    "select consent_contact as contact, consent_alerts as alerts from leads where id = $1 for update",
    [leadId],
  );
  for (const kind of ["contact", "alerts"] as const) {
    const granted = want[kind];
    if (granted === undefined || granted === now[kind]) continue;
    await q(`update leads set consent_${kind} = $2, consent_${kind}_at = now() where id = $1`, [leadId, granted]);
    await q("insert into consent_log (lead_id, kind, granted, wording) values ($1, $2, $3, $4)", [
      leadId,
      kind,
      granted,
      CONSENT_WORDING[kind],
    ]);
    now[kind] = granted;
    if (kind === "contact") await queueCrm(q, leadId, "consent");
  }
  return now;
}
