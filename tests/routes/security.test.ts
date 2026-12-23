import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { POST as callback } from "@/app/api/callback/route";
import { POST as consent } from "@/app/api/consent/route";
import { POST as events } from "@/app/api/events/route";
import { POST as logout } from "@/app/api/logout/route";
import { POST as erase } from "@/app/api/me/delete/route";
import { GET as me } from "@/app/api/me/route";
import { POST as request } from "@/app/api/otp/request/route";
import { POST as verify } from "@/app/api/otp/verify/route";
import { GET as saved } from "@/app/api/saved/route";
import { q, seed } from "@/lib/db";
import { LIMITS, allowEvent, clientAddress, fromThisServer } from "@/lib/limits";
import { getSender } from "@/lib/sms";
import { browser, freshDb } from "../helpers";

const PHONE = "9000000001";
const headers = { origin: "http://localhost:3000", "user-agent": "Mozilla/5.0 (test) Safari/605" };
type Browser = ReturnType<typeof browser>;
type Handler = Parameters<Browser["call"]>[0];
let me1: Browser;

const post = (handler: Handler, body: unknown = {}, b = me1, extra: Record<string, string> = {}) =>
  b.call(handler, { method: "POST", body, headers: { ...headers, ...extra } });

/** Moves every sent code back in time, as if the buyer had waited. */
const wait = (span: string) => q("update otp_sends set created_at = created_at - $1::interval", [span]);

async function signIn(b = me1, phone = PHONE, extra: object = {}) {
  await wait("1 minute");
  const sent = await post(request, { phone }, b);
  expect(sent.status).toBe(200);
  return post(verify, { phone, code: sent.json.demoCode, ...extra }, b);
}
const wrong = (code: string) => (code === "111111" ? "222222" : "111111");
const one = async (sql: string, params: unknown[] = []) => (await q<{ n: number }>(sql, params))[0].n;

beforeEach(async () => {
  await freshDb();
  me1 = browser();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("codes", () => {
  test("a requested code signs in, once", async () => {
    const sent = await post(request, { phone: "+91 90000 00001" });
    const code = sent.json.demoCode;
    const [row] = await q<{ code_hash: string }>("select code_hash from otp_codes");
    expect(row.code_hash).not.toContain(code);
    const done = await post(verify, { phone: PHONE, code });
    expect(done.json.lead.phone).toBe("90xxxxxx01");
    expect((await me1.call(me)).json.lead.phone).toBe("90xxxxxx01");
    expect((await post(verify, { phone: PHONE, code }, browser())).status).toBe(400);
  });

  test("five wrong codes lock the number, and a resend does not open it", async () => {
    const { json } = await post(request, { phone: PHONE });
    const tries = [];
    for (let i = 0; i < 5; i++) tries.push((await post(verify, { phone: PHONE, code: wrong(json.demoCode) })).status);
    expect(tries).toEqual([400, 400, 400, 400, 429]);
    expect((await post(verify, { phone: PHONE, code: json.demoCode })).status).toBe(429);
    await wait("1 minute");
    const again = await post(request, { phone: PHONE });
    expect(again.status).toBe(429);
    expect(again.json.demoCode).toBeUndefined();
    expect((await post(verify, { phone: PHONE, code: json.demoCode })).status).toBe(429);

    await q("update otp_codes set locked_until = now() - interval '1 second', expires_at = now() - interval '5 minutes'");
    expect((await signIn()).status).toBe(200);
  });

  test("guesses sent together cannot share a try", async () => {
    const { json } = await post(request, { phone: PHONE });
    const all = await Promise.all(
      Array.from({ length: 12 }, () => post(verify, { phone: PHONE, code: wrong(json.demoCode) })),
    );
    expect(all.filter((r) => r.status === 400)).toHaveLength(4);
    expect(await one("select attempts as n from otp_codes")).toBe(5);
  });

  test("a resend keeps the count of wrong tries", async () => {
    const { json } = await post(request, { phone: PHONE });
    for (let i = 0; i < 4; i++) await post(verify, { phone: PHONE, code: wrong(json.demoCode) });
    await wait("1 minute");
    const next = await post(request, { phone: PHONE });
    expect(next.status).toBe(200);
    expect((await post(verify, { phone: PHONE, code: wrong(next.json.demoCode) })).status).toBe(429);
  });

  test("a stranger who knows the number cannot use up its tries, replace its code or lock it", async () => {
    const mine = await post(request, { phone: PHONE });
    expect(mine.setCookies.find((c) => c.name === "otp")?.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
    // Without a code of their own, their guesses are refused and count against nobody.
    const stranger = browser();
    for (let i = 0; i < 6; i++) expect((await post(verify, { phone: PHONE, code: wrong(mine.json.demoCode) }, stranger)).status).toBe(400);
    expect((await post(verify, { phone: PHONE, code: mine.json.demoCode }, stranger)).status).toBe(400);
    const forged = browser();
    await forged.call(async () => new Response(null), { cookies: { otp: "made-up" } });
    expect((await post(verify, { phone: PHONE, code: mine.json.demoCode }, forged)).status).toBe(400);
    expect(await one("select attempts as n from otp_codes")).toBe(0);
    // With one, they lock only themselves out.
    await wait("1 minute");
    const theirs = await post(request, { phone: PHONE }, stranger);
    for (let i = 0; i < 5; i++) await post(verify, { phone: PHONE, code: wrong(theirs.json.demoCode) }, stranger);
    expect((await post(verify, { phone: PHONE, code: theirs.json.demoCode }, stranger)).status).toBe(429);
    const done = await post(verify, { phone: PHONE, code: mine.json.demoCode });
    expect(done.status).toBe(200);
    expect(done.cookies.otp).toBeUndefined();
    expect(await one("select count(*)::int as n from otp_codes")).toBe(0);
  });

  test("an expired code is refused", async () => {
    const { json } = await post(request, { phone: PHONE });
    await q("update otp_codes set expires_at = now() - interval '1 second'");
    expect((await post(verify, { phone: PHONE, code: json.demoCode })).json.error).toMatch(/expired/);
  });

  test("limits per number: 30 seconds, hour and day", async () => {
    expect((await post(request, { phone: PHONE })).status).toBe(200);
    expect((await post(request, { phone: PHONE })).status).toBe(429);
    for (let i = 1; i < LIMITS.perNumberHour; i++) {
      await wait("1 minute");
      expect((await post(request, { phone: PHONE })).status).toBe(200);
    }
    await wait("1 minute");
    expect((await post(request, { phone: PHONE })).status).toBe(429);
    for (let i = LIMITS.perNumberHour; i < LIMITS.perNumberDay; i++) {
      await wait("61 minutes");
      expect((await post(request, { phone: PHONE })).status).toBe(200);
    }
    await wait("61 minutes");
    expect((await post(request, { phone: PHONE })).status).toBe(429);
    await wait("24 hours");
    expect((await post(request, { phone: PHONE })).status).toBe(200);
  });

  test("a stranger asking for codes for a number does not use up its owner's, and the number has a ceiling of its own", async () => {
    const ask = (last: number) => post(request, { phone: PHONE }, browser(), { "x-forwarded-for": `198.51.100.${last}` });
    for (let i = 0; i < LIMITS.perNumberHour; i++) {
      expect((await ask(1)).status).toBe(200);
      await wait("1 minute");
    }
    expect((await ask(1)).status).toBe(429);
    expect((await ask(2)).status).toBe(200);
    // Straight after, from elsewhere: the 30 seconds are each asker's own too.
    expect((await ask(3)).status).toBe(200);
    for (let i = LIMITS.perNumberHour + 2; i < LIMITS.perNumberHourAll; i++) expect((await ask(10 + i)).status).toBe(200);
    expect((await ask(99)).status).toBe(429);
    await wait("61 minutes");
    for (let i = LIMITS.perNumberHourAll; i < LIMITS.perNumberDayAll; i++) expect((await ask(100 + i)).status).toBe(200);
    await wait("61 minutes");
    expect((await ask(200)).json.error).toMatch(/today/);
  });

  test("limit per address", async () => {
    const from = { "x-forwarded-for": "203.0.113.7" };
    for (let i = 0; i < LIMITS.perAddressHour; i++) {
      expect((await post(request, { phone: `91000000${String(i).padStart(2, "0")}` }, me1, from)).status).toBe(200);
    }
    expect((await post(request, { phone: PHONE }, me1, from)).status).toBe(429);
    expect((await post(request, { phone: PHONE }, me1, { "x-forwarded-for": "203.0.113.8" })).status).toBe(200);
  });

  test("daily limit per address, whole IPv6 network included", async () => {
    const send = (i: number, last: string) =>
      post(request, { phone: `92000000${String(i).padStart(2, "0")}` }, me1, { "x-forwarded-for": `2001:db8:1:2::${last}` });
    for (let i = 0; i < LIMITS.perAddressDay; i++) {
      if (i % 20 === 0) await wait("61 minutes");
      expect((await send(i, i.toString(16))).status).toBe(200);
    }
    await wait("61 minutes");
    expect((await send(98, "ffff")).status).toBe(429);
    expect((await post(request, { phone: PHONE }, me1, { "x-forwarded-for": "2001:db8:1:3::1" })).status).toBe(200);
    await wait("24 hours");
    expect((await send(99, "1")).status).toBe(200);
  });

  test("daily ceiling refuses and logs", async () => {
    vi.stubEnv("SMS_DAILY_CAP", "1");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post(request, { phone: PHONE })).status).toBe(200);
    expect((await post(request, { phone: "9000000002" })).status).toBe(503);
    expect(log.mock.calls.flat().join(" ")).toMatch(/daily ceiling/);
    expect(log.mock.calls.flat().join(" ")).not.toContain("9000000002");
  });

  test("the reply holds no code when the sender is not the screen", async () => {
    vi.stubEnv("SMS_SENDER", "msg91");
    vi.stubEnv("MSG91_AUTH_KEY", "test");
    vi.stubEnv("MSG91_TEMPLATE_ID", "test");
    const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json({ type: "success" }));
    vi.stubGlobal("fetch", fetched);
    const sent = await post(request, { phone: PHONE });
    expect(sent.json).toEqual({ ok: true });
    const code = JSON.parse(String(fetched.mock.calls[0][1].body)).recipients[0].OTP;
    expect((await post(verify, { phone: PHONE, code })).status).toBe(200);
  });

  test("production refuses the screen sender and a missing key", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("OTP_KEY", "");
    vi.stubEnv("ALLOW_SCREEN_OTP", "");
    expect(() => getSender()).toThrow(/not allowed in production/);
    vi.stubEnv("ALLOW_SCREEN_OTP", "1");
    expect(getSender().serves(PHONE)).toBe(false);
    vi.stubEnv("SCREEN_OTP_NUMBERS", " +91 90000 00001, 09000000003,,nonsense");
    expect(["9000000001", "9000000003", "9000000002"].map((p) => getSender().serves(p))).toEqual([true, true, false]);
    expect(await getSender().send(PHONE, "123456", 1)).toEqual({ demoCode: "123456" });
    const { hashCode } = await import("@/lib/sms");
    expect(() => hashCode(PHONE, "123456")).toThrow(/OTP_KEY/);
    const { default: config } = await import("@/next.config");
    expect(() => config("phase-production-server")).toThrow(/OTP_KEY/);
    expect(config("phase-production-build").poweredByHeader).toBe(false);
  });

  test("in production a number that is not listed gets no code from the screen sender", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("OTP_KEY", "test");
    vi.stubEnv("ALLOW_SCREEN_OTP", "1");
    vi.stubEnv("SCREEN_OTP_NUMBERS", "9000000003");
    const { SITE } = await import("@/lib/site");
    const from = { origin: new URL(SITE.url).origin };
    const no = await post(request, { phone: PHONE }, me1, from);
    expect(no.status).toBe(503);
    expect(no.json).toEqual({ error: "Sign-in by SMS is not switched on yet." });
    expect(await one("select count(*)::int as n from otp_codes")).toBe(0);
    expect(await one("select count(*)::int as n from otp_sends")).toBe(0);
    expect((await post(request, { phone: "9000000003" }, me1, from)).json.demoCode).toMatch(/^\d{6}$/);
  });

  test("in production nobody is signed in to an invented lead", async () => {
    const invented = "9000000101";
    await seed();
    vi.stubEnv("OTP_KEY", "test");
    const { SITE } = await import("@/lib/site");
    const from = { origin: new URL(SITE.url).origin };
    // A code asked for before the server knew better, to reach the check behind the first one.
    const early = await post(request, { phone: invented }, me1, from);
    expect(early.json.demoCode).toMatch(/^\d{6}$/);
    await wait("1 minute");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOW_SCREEN_OTP", "1");
    vi.stubEnv("SCREEN_OTP_NUMBERS", `${invented},${PHONE}`);
    const refusal = "The code could not be sent. Try again in a minute.";
    expect(await post(request, { phone: invented }, me1, from)).toMatchObject({ status: 502, json: { error: refusal } });
    expect(await one("select count(*)::int as n from otp_sends")).toBe(1);
    expect(await post(verify, { phone: invented, code: early.json.demoCode }, me1, from)).toMatchObject({ status: 502, json: { error: refusal } });
    expect(await one("select count(*)::int as n from sessions")).toBe(0);
    expect((await post(request, { phone: PHONE }, browser(), from)).status).toBe(200);
  });

  test("production does not send real SMS without Turnstile", () => {
    vi.stubEnv("SMS_SENDER", "msg91");
    vi.stubEnv("MSG91_AUTH_KEY", "test");
    vi.stubEnv("MSG91_TEMPLATE_ID", "test");
    vi.stubEnv("TURNSTILE_SECRET", "");
    expect(() => getSender()).not.toThrow();
    vi.stubEnv("NODE_ENV", "production");
    expect(() => getSender()).toThrow(/TURNSTILE_SECRET is not set/);
    vi.stubEnv("TURNSTILE_SECRET", "test");
    expect(() => getSender()).not.toThrow();
  });

  test("Turnstile is checked when its secret is set", async () => {
    vi.stubEnv("TURNSTILE_SECRET", "test");
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) =>
      Response.json({ success: JSON.parse(String(init.body)).response === "good" })));
    expect((await post(request, { phone: PHONE })).status).toBe(403);
    expect((await post(request, { phone: PHONE, turnstile: "bad" })).status).toBe(403);
    expect((await post(request, { phone: PHONE, turnstile: "good" })).status).toBe(200);
  });

  test("addresses: last hop, and one IPv6 network counts as one", () => {
    const of = (v: string) => clientAddress(new Request("http://x", { headers: { "x-forwarded-for": v } }));
    expect(of("1.1.1.1, 203.0.113.7")).toBe("203.0.113.7");
    expect(of("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(of("2001:db8:1:2:3:4:5:6")).toBe(of("2001:0db8:1:2::9"));
    expect(of("2001:db8::1")).toBe("2001:db8:0:0");
    const local = (v: string) => fromThisServer(new Request("http://x", { headers: { "x-forwarded-for": v } }));
    expect(["127.0.0.1", "::1", "::ffff:127.0.0.1"].map(local)).toEqual([true, true, true]);
    expect(["203.0.113.7", "127.0.0.1, 203.0.113.7", "127.0.0.1.evil", "::2", ""].map(local)).toEqual(Array(5).fill(false));
  });
});

describe("consent", () => {
  const log = () => q("select kind, granted from consent_log order by id");

  test("signing in again leaves it alone", async () => {
    await signIn(me1, PHONE, { consentContact: true, consentAlerts: false });
    expect(await log()).toEqual([{ kind: "contact", granted: true }]);
    const second = await signIn(browser(), PHONE, { consentContact: false, consentAlerts: false });
    expect(second.json.lead.consentContact).toBe(true);
    expect(await log()).toHaveLength(1);
  });

  test("a change is logged once", async () => {
    await signIn();
    for (let i = 0; i < 2; i++) await post(consent, { contact: true, alerts: false });
    expect(await log()).toEqual([{ kind: "contact", granted: true }]);
    const off = await post(consent, { contact: false });
    expect(off.json).toMatchObject({ consentContact: false, consentAlerts: false });
    expect(await log()).toHaveLength(2);
  });
});

describe("sessions", () => {
  test("only the hash is stored, and an expired one is refused", async () => {
    const done = await signIn();
    const [row] = await q<{ token: string }>("select token from sessions");
    expect(row.token).not.toBe(done.cookies.sid);
    expect((await browser().call(me, { cookies: { sid: row.token } })).json.lead).toBeNull();
    await q("update sessions set expires_at = now() - interval '1 second'");
    expect((await me1.call(me)).json.lead).toBeNull();
  });

  test("renewed on use, at most once a day", async () => {
    await signIn();
    expect((await me1.call(me)).setCookies).toHaveLength(0);
    await q("update sessions set expires_at = now() + interval '10 days'");
    expect((await me1.call(me)).setCookies[0].options.maxAge).toBe(60 * 86400);
    expect(await one("select round(extract(epoch from expires_at - now()) / 86400)::int as n from sessions")).toBe(60);
    expect((await me1.call(me)).setCookies).toHaveLength(0);
  });

  test("sign out ends it", async () => {
    await signIn();
    expect((await post(logout)).cookies.sid).toBeUndefined();
    expect(await one("select count(*)::int as n from sessions")).toBe(0);
  });
});

test("delete my data removes everything about the person and nobody else", async () => {
  await post(events, { type: "search" });
  await signIn(me1, PHONE, { consentContact: true });
  await post(callback, { channel: "call" });
  const other = browser();
  await signIn(other, "9000000002", { consentContact: true });

  expect((await post(erase)).status).toBe(200);
  for (const t of ["leads", "sessions", "visitors", "consent_log"]) {
    expect([t, await one(`select count(*)::int as n from ${t}`)]).toEqual([t, 1]);
  }
  expect(await one("select count(*)::int as n from events")).toBe(1);
  expect(await one("select count(*)::int as n from callback_requests")).toBe(0);
  expect((await me1.call(me)).json.lead).toBeNull();
  expect((await other.call(me)).json.lead).not.toBeNull();
});

test("after signing out, the next person's activity is not added to the first one's lead", async () => {
  await signIn();
  const vid = (await post(events, { type: "search" })).cookies.vid;
  expect((await post(logout)).cookies.vid).toBeUndefined();
  const next = await post(events, { type: "project_view" });
  expect(next.cookies.vid).not.toBe(vid);
  expect(await one("select count(*)::int as n from events e join visitors v on v.id = e.visitor_id where v.lead_id is null")).toBe(1);
});

test("no cache may keep a reply that depends on who is signed in", async () => {
  const get = async (h: Handler) => (await me1.call(h)).headers.get("cache-control");
  expect([await get(me), await get(saved)]).toEqual(["private, no-store", "private, no-store"]);
  expect((await signIn()).headers.get("cache-control")).toBe("private, no-store");
  expect([await get(me), await get(saved)]).toEqual(["private, no-store", "private, no-store"]);
  for (const h of [consent, logout]) expect((await post(h)).headers.get("cache-control")).toBe("private, no-store");
});

test("a second person on the same browser does not inherit the first one's activity", async () => {
  await signIn();
  await post(logout);
  await signIn(me1, "9000000002");
  expect(await one("select count(distinct lead_id)::int as n from visitors")).toBe(2);
});

const routes = { request, verify, consent, callback, logout, erase, events };
test.each(Object.entries(routes))("%s refuses another site's request", async (_name, handler) => {
  const body = { phone: PHONE, code: "123456", type: "search" };
  for (const origin of ["https://evil.example", "null", "http://localhost.evil.example"]) {
    expect((await post(handler as Handler, body, me1, { origin })).status).toBe(403);
  }
  expect((await me1.call(handler as Handler, { method: "POST", body })).status).toBe(403);
});

test("malformed bodies are refused", async () => {
  const bad: [Handler, unknown][] = [
    [request, "not json"], [request, {}], [request, { phone: 9000000001 }], [request, { phone: "12345" }],
    [verify, { phone: PHONE }], [verify, { phone: PHONE, code: "12345a" }],
    [verify, { phone: PHONE, code: "123456", consentContact: "yes" }],
    [consent, "null"], [consent, { contact: 1 }], [callback, { channel: "fax" }],
    [events, "[]"], [events, { type: "callback" }], [events, { type: "search", meta: "x" }],
  ];
  for (const [handler, body] of bad) expect((await post(handler, body)).status).toBe(400);
});

describe("events", () => {
  test("bots leave no trace", async () => {
    const res = await post(events, { type: "search" }, me1, { "user-agent": "Googlebot/2.1" });
    expect(res.status).toBe(200);
    expect(res.setCookies).toHaveLength(0);
    expect(await one("select count(*)::int as n from visitors")).toBe(0);
  });

  test("capped per visitor per day", async () => {
    const first = await post(events, { type: "project_view", slug: "no-such-project" });
    expect(first.status).toBe(200);
    await q("insert into events (visitor_id, type) select $1, 'search' from generate_series(2, $2)", [
      first.cookies.vid,
      LIMITS.eventsPerDay,
    ]);
    expect((await post(events, { type: "search" })).status).toBe(429);
    expect((await post(events, { type: "search" }, browser())).status).toBe(200);
  });

  test("new visitors are capped per address, with or without a made-up cookie", async () => {
    const from = { "x-forwarded-for": "203.0.113.7" };
    expect((await post(events, { type: "search" }, me1, from)).status).toBe(200);
    await q("update address_use set n = $1 where kind = 'visitor'", [LIMITS.visitorsPerAddressDay]);
    const fresh = await post(events, { type: "search" }, browser(), from);
    expect(fresh.status).toBe(429);
    expect(fresh.setCookies).toHaveLength(0);
    const forged = browser();
    await forged.call(async () => new Response(null), { cookies: { vid: crypto.randomUUID() } });
    expect((await post(events, { type: "search" }, forged, from)).status).toBe(429);
    expect(await one("select count(*)::int as n from visitors")).toBe(1);
    // Someone already here carries on, and other addresses are not affected.
    expect((await post(events, { type: "search" }, me1, from)).status).toBe(200);
    expect((await post(events, { type: "search" }, browser(), { "x-forwarded-for": "203.0.113.8" })).status).toBe(200);
  });

  test("events are capped per address, and old counts are cleared", async () => {
    const vid = (await post(events, { type: "search" })).cookies.vid;
    await q("insert into address_use (day, ip_hash, kind, n) values (current_date - 5, 'old', 'event', 9)");
    await q("update address_use set n = $1 where kind = 'event' and ip_hash <> 'old'", [LIMITS.eventsPerAddressDay - 1]);
    expect(await allowEvent(vid, "unknown")).toBe(true);
    expect(await allowEvent(vid, "unknown")).toBe(false);
    expect(await allowEvent(vid, "203.0.113.9")).toBe(true);
    expect(await one("select count(*)::int as n from address_use where ip_hash = 'old'")).toBe(0);
  });
});
