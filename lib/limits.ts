import { isIPv6 } from "node:net";
import { q, type Query as Q } from "./db";
import { keyedHash } from "./sms";

export const LIMITS = {
  codeMinutes: 10,
  tries: 5,
  lockMinutes: 15,
  /** For one number asked for from one address, so that a stranger elsewhere does not use up its owner's. */
  perNumberHour: 5,
  perNumberDay: 10,
  /** For one number whoever asks, so that nobody is flooded with messages we pay for. */
  perNumberHourAll: 15,
  perNumberDayAll: 30,
  /** Mobile networks put many people behind one address, so this is looser than the limits per number. */
  perAddressHour: 30,
  /** Well under the ceiling for everyone, so one address cannot use up the whole site's codes. */
  perAddressDay: 40,
  eventsPerDay: 500,
  /** These two only stop a flood: many people can share one address. */
  eventsPerAddressDay: 5000,
  visitorsPerAddressDay: 500,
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

/**
 * True when the request was made on the server itself. Next fills in the address of a direct caller, and nginx
 * writes over whatever a visitor sent, so nobody outside can claim this one.
 */
export function fromThisServer(req: Request): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "";
  return /^(::ffff:)?127\.\d+\.\d+\.\d+$/i.test(ip) || ip === "::1";
}

export interface Refusal {
  status: 429 | 503;
  error: string;
}

/**
 * Decides whether a code may be sent now, and if so counts it and returns the id of its row. Must run inside `tx()`.
 * One lock covers all senders, so requests arriving together cannot each see room for one more.
 * A send the provider refused (refused_at) reached nobody and cost nothing, so it counts only towards the 30 seconds
 * and the limits per address, which keep anyone from hammering a provider that is in trouble.
 * `challenge` is this browser's, hashed: a lock belongs to the browser that typed the wrong codes.
 */
export async function reserveSend(q: Q, phone: string, address: string, challenge: string): Promise<Refusal | { id: number }> {
  await q("select pg_advisory_xact_lock(20260101)");
  const phoneHash = keyedHash("phone", phone);
  const [lock] = await q<{ minutes: number }>(
    `select ceil(extract(epoch from locked_until - now()) / 60)::int as minutes
     from otp_codes where phone_hash = $1 and challenge_hash = $2 and locked_until > now()`,
    [phoneHash, challenge],
  );
  if (lock) return { status: 429, error: lockedMessage(lock.minutes) };

  const ipHash = keyedHash("address", address);
  const [n] = await q<{ just_now: number; hour: number; day: number; hour_all: number; day_all: number; address: number; address_day: number; total: number }>(
    `select
       (count(*) filter (where phone_hash = $1 and ip_hash = $2 and created_at > now() - interval '30 seconds'))::int as just_now,
       (count(*) filter (where phone_hash = $1 and ip_hash = $2 and created_at > now() - interval '1 hour' and refused_at is null))::int as hour,
       (count(*) filter (where phone_hash = $1 and ip_hash = $2 and refused_at is null))::int as day,
       (count(*) filter (where phone_hash = $1 and created_at > now() - interval '1 hour' and refused_at is null))::int as hour_all,
       (count(*) filter (where phone_hash = $1 and refused_at is null))::int as day_all,
       (count(*) filter (where ip_hash = $2 and created_at > now() - interval '1 hour'))::int as address,
       (count(*) filter (where ip_hash = $2))::int as address_day,
       (count(*) filter (where refused_at is null))::int as total
     from otp_sends where created_at > now() - interval '24 hours'`,
    [phoneHash, ipHash],
  );
  if (n.just_now) return { status: 429, error: "A code was just asked for. Wait 30 seconds before asking for another." };
  if (n.hour >= LIMITS.perNumberHour || n.hour_all >= LIMITS.perNumberHourAll) {
    return { status: 429, error: "Too many codes for this number. Try again in an hour." };
  }
  if (n.day >= LIMITS.perNumberDay || n.day_all >= LIMITS.perNumberDayAll) {
    return { status: 429, error: "Too many codes for this number today. Try again tomorrow." };
  }
  if (n.address >= LIMITS.perAddressHour) {
    return { status: 429, error: "Too many codes asked for from your connection. Try again in an hour." };
  }
  if (n.address_day >= LIMITS.perAddressDay) {
    return { status: 429, error: "Too many codes asked for from your connection today. Try again tomorrow." };
  }
  if (n.total >= dailyCap()) {
    console.error(`ALERT sign-in codes: daily ceiling of ${dailyCap()} reached, no more are being sent`);
    return { status: 503, error: "We cannot send codes right now. Try again later." };
  }
  const [row] = await q<{ id: number }>("insert into otp_sends (phone_hash, ip_hash) values ($1, $2) returning id", [phoneHash, ipHash]);
  return row;
}

export function lockedMessage(minutes: number): string {
  return `Too many wrong tries. Wait ${minutes} ${minutes === 1 ? "minute" : "minutes"}, then ask for a new code.`;
}

/** Counts one more of `kind` for this address today. False, and nothing written, once it has had `max`. */
async function countUse(ipHash: string, kind: "event" | "visitor", max: number): Promise<boolean> {
  const [row] = await q<{ n: number }>(
    `insert into address_use as u (day, ip_hash, kind, n) values ((now() at time zone 'utc')::date, $1, $2, 1)
     on conflict (day, ip_hash, kind) do update set n = u.n + 1 where u.n < $3 returning n`,
    [ipHash, kind, max],
  );
  // The first use by an address each day also clears out old days, so nothing else has to.
  if (row?.n === 1) await q("delete from address_use where day < (now() at time zone 'utc')::date - 1");
  return Boolean(row);
}

/**
 * Whether one more event may be written, and if so counts it. Limited per visitor, and per address because a
 * program can drop its cookie, or make one up, and be a new visitor each time. No person gets near either.
 */
export async function allowEvent(visitor: string | null, address: string): Promise<boolean> {
  const [seen] = visitor
    ? await q<{ n: number }>(
        `select (select count(*)::int from events where visitor_id = $1 and created_at > now() - interval '24 hours') as n
         from visitors where id = $1`,
        [visitor],
      )
    : [];
  if (seen && seen.n >= LIMITS.eventsPerDay) return false;
  const ipHash = keyedHash("address", address);
  if (!seen && !(await countUse(ipHash, "visitor", LIMITS.visitorsPerAddressDay))) return false;
  return countUse(ipHash, "event", LIMITS.eventsPerAddressDay);
}

const BOTS =
  /bot\b|bots\b|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|curl\/|wget|python|java\/|go-http|okhttp|axios|node-fetch|scrapy|phantomjs|puppeteer|playwright|monitor|uptime/i;

/** Obvious automation only: anything that names itself, or sends no name at all. */
export function isBot(req: Request): boolean {
  const agent = req.headers.get("user-agent");
  return !agent || BOTS.test(agent);
}
