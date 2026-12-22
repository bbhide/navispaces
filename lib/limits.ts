import { isIPv6 } from "node:net";
import { q, type Query as Q } from "./db";
import { keyedHash } from "./sms";

export const LIMITS = {
  codeMinutes: 10,
  tries: 5,
  lockMinutes: 15,
  perNumberHour: 5,
  perNumberDay: 10,
  /** Mobile networks put many people behind one address, so this is looser than the limits per number. */
  perAddressHour: 30,
  eventsPerDay: 500,
};

/** The most codes sent in any 24 hours, across everyone. Every SMS costs money. */
function dailyCap(): number {
  const n = Number(process.env.SMS_DAILY_CAP);
  return process.env.SMS_DAILY_CAP && Number.isFinite(n) ? n : 500;
}

/**
 * The visitor's address. nginx sets the header, so the last entry is the one to trust.
 * An IPv6 customer holds a whole /64, so that much of the address counts as one.
 */
export function clientAddress(req: Request): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
  const v4 = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4) return v4[1];
  if (!isIPv6(ip)) return ip;
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const gap = tail === undefined ? [] : Array(Math.max(0, 8 - left.length - right.length)).fill("0");
  return [...left, ...gap, ...right].slice(0, 4).map((h) => parseInt(h, 16).toString(16)).join(":");
}

export interface Refusal {
  status: 429 | 503;
  error: string;
}

/**
 * Decides whether a code may be sent now, and if so counts it. Must run inside `tx()`.
 * One lock covers all senders, so requests arriving together cannot each see room for one more.
 */
export async function reserveSend(q: Q, phone: string, address: string): Promise<Refusal | null> {
  await q("select pg_advisory_xact_lock(20260101)");
  const [lock] = await q<{ minutes: number }>(
    `select ceil(extract(epoch from locked_until - now()) / 60)::int as minutes
     from otps where phone = $1 and locked_until > now()`,
    [phone],
  );
  if (lock) return { status: 429, error: lockedMessage(lock.minutes) };

  const phoneHash = keyedHash("phone", phone);
  const ipHash = keyedHash("address", address);
  const [n] = await q<{ just_now: number; hour: number; day: number; address: number; total: number }>(
    `select
       (count(*) filter (where phone_hash = $1 and created_at > now() - interval '30 seconds'))::int as just_now,
       (count(*) filter (where phone_hash = $1 and created_at > now() - interval '1 hour'))::int as hour,
       (count(*) filter (where phone_hash = $1))::int as day,
       (count(*) filter (where ip_hash = $2 and created_at > now() - interval '1 hour'))::int as address,
       count(*)::int as total
     from otp_sends where created_at > now() - interval '24 hours'`,
    [phoneHash, ipHash],
  );
  if (n.just_now) return { status: 429, error: "A code was just sent. Wait 30 seconds before asking for another." };
  if (n.hour >= LIMITS.perNumberHour) return { status: 429, error: "Too many codes for this number. Try again in an hour." };
  if (n.day >= LIMITS.perNumberDay) return { status: 429, error: "Too many codes for this number today. Try again tomorrow." };
  if (n.address >= LIMITS.perAddressHour) {
    return { status: 429, error: "Too many codes asked for from your connection. Try again in an hour." };
  }
  if (n.total >= dailyCap()) {
    console.error(`ALERT sign-in codes: daily ceiling of ${dailyCap()} reached, no more are being sent`);
    return { status: 503, error: "We cannot send codes right now. Try again later." };
  }
  await q("insert into otp_sends (phone_hash, ip_hash) values ($1, $2)", [phoneHash, ipHash]);
  return null;
}

export function lockedMessage(minutes: number): string {
  return `Too many wrong tries. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}, then ask for a new code.`;
}

/** True once a visitor has recorded a full day's worth of activity. No person gets near it. */
export async function overEventCap(visitor: string): Promise<boolean> {
  const [{ n }] = await q<{ n: number }>(
    "select count(*)::int as n from events where visitor_id = $1 and created_at > now() - interval '24 hours'",
    [visitor],
  );
  return n >= LIMITS.eventsPerDay;
}

const BOTS =
  /bot\b|bots\b|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|curl\/|wget|python|java\/|go-http|okhttp|axios|node-fetch|scrapy|phantomjs|puppeteer|playwright|monitor|uptime/i;

/** Obvious automation only: anything that names itself, or sends no name at all. */
export function isBot(req: Request): boolean {
  const agent = req.headers.get("user-agent");
  return !agent || BOTS.test(agent);
}
