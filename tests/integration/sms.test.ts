import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { POST as request } from "@/app/api/otp/request/route";
import { POST as verify } from "@/app/api/otp/verify/route";
import { q } from "@/lib/db";
import { LIMITS } from "@/lib/limits";
import { browser, freshDb } from "../helpers";
import { shortTimeouts, standIn, watchLog, type Answer, type Seen } from "./stand-in";

/* MSG91's Flow API as docs.msg91.com/sms/send-sms describes it. Its error bodies come from there, the SendOTP page and
   the "API failed" list in its help pages. Bodies with a numeric code follow the form of its older API's example. */
const PHONE = "9000000001";
const KEY = "msg91TestKeyAbc123";
const SENT = { json: { type: "success", message: "5e1e93cad6fc054d8e759a5b" } };
const no = (message: string, code?: string, status = 200): Answer => ({ status, json: { type: "error", message, ...(code && { code }) } });

function msg91(r: Seen): Answer {
  if (r.method !== "POST" || r.path !== "/api/v5/flow") return { status: 404, text: "<h1>Not found</h1>" };
  if (!r.headers.authkey) return no("Auth Key missing", undefined, 401);
  if (r.headers.authkey !== KEY) return no("Invalid authentication key", "207");
  if (!String(r.headers["content-type"]).startsWith("application/json") || !r.headers.accept) return no("bad headers");
  if (!r.body.template_id) return no("flow id missing");
  if (r.body.template_id !== "flow-1") return no("The provided flow ID or template ID is invalid.");
  const to = r.body.recipients;
  if (!Array.isArray(to) || to.length !== 1 || !/^91[6-9]\d{9}$/.test(to[0].mobiles)) return no("Please enter atleast one number to send sms.");
  if (!/^\d{6}$/.test(to[0].OTP) || !["0", "1"].includes(r.body.short_url)) return no("bad variables");
  return SENT;
}

let provider: Awaited<ReturnType<typeof standIn>>;
let buyer: ReturnType<typeof browser>;
let log: () => string;
const post = (handler: typeof request, body: object) =>
  buyer.call(handler, { method: "POST", body, headers: { origin: "http://localhost:3000", "user-agent": "Mozilla/5.0 (test) Safari/605" } });
const count = async (table: string) => (await q<{ n: number }>(`select count(*)::int as n from ${table}`))[0].n;
const lastCode = () => provider.seen.at(-1)!.body.recipients[0].OTP as string;

beforeEach(async () => {
  await freshDb();
  buyer = browser();
  provider = await standIn("https://control.msg91.com", msg91);
  vi.stubEnv("SMS_SENDER", "msg91");
  vi.stubEnv("MSG91_AUTH_KEY", KEY);
  vi.stubEnv("MSG91_TEMPLATE_ID", "flow-1");
  log = watchLog();
});
afterEach(async () => {
  await provider.close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a code goes out once, in the documented form, and signs the buyer in", async () => {
  expect(await post(request, { phone: PHONE })).toMatchObject({ status: 200, json: { ok: true } });
  expect(provider.seen).toHaveLength(1);
  expect(provider.seen[0].path).not.toContain(PHONE);
  expect((await post(verify, { phone: PHONE, code: lastCode() })).status).toBe(200);
  expect(log()).toBe("");
});

/** Nothing about the buyer, the code or the account may be in the log. */
function cleanLog() {
  const text = log();
  for (const secret of [PHONE, KEY, lastCode()]) expect(text).not.toContain(secret);
  return text;
}

/** Moves every send back in time, as if the buyer had waited. */
const wait = (span: string) => q("update otp_sends set created_at = created_at - $1::interval", [span]);
/** Sends that were not refused. */
const counted = async () => (await q("select 1 from otp_sends where refused_at is null")).length;

describe("a refusal is a failure, whatever its HTTP status, and uses up none of the number's allowance", () => {
  test.each<[string, Answer, RegExp]>([
    ["no balance", no(`No balance to send to 91${PHONE}`, "301"), /HTTP 200, code 301/],
    ["a template not approved yet", no("Flow Not Yet Approved", "401"), /HTTP 200, code 401/],
    ["no DLT template id", no("DLT Template Id Missing", "211"), /code 211/],
    ["a blocked number", no("International Number blocked", "407"), /code 407/],
    ["a server not on their list", no("IP not whitelisted", "418"), /code 418/],
    ["an unknown template", no("The provided flow ID or template ID is invalid."), /HTTP 200\)/],
    ["no key", no("Auth Key missing", undefined, 401), /HTTP 401/],
    ["too many requests", { status: 429, text: "slow down" }, /HTTP 429/],
  ])("%s", async (_name, answer, reason) => {
    provider.reply = () => answer;
    // More often than one number may be sent codes in an hour.
    for (let i = 0; i <= LIMITS.perNumberHour; i++) {
      expect(await post(request, { phone: PHONE })).toMatchObject({ status: 502, json: { error: "The code could not be sent. Try again in a minute." } });
      expect((await post(request, { phone: PHONE })).status).toBe(429); // the 30 seconds still hold
      await wait("1 minute");
    }
    expect(provider.seen).toHaveLength(LIMITS.perNumberHour + 1);
    expect([await count("otp_codes"), await count("otp_sends"), await counted()]).toEqual([0, LIMITS.perNumberHour + 1, 0]);
    expect(cleanLog()).toMatch(reason);
    // The same buyer gets a code as soon as it works again.
    provider.reply = msg91;
    expect((await post(request, { phone: PHONE })).status).toBe(200);
    expect((await post(verify, { phone: PHONE, code: lastCode() })).status).toBe(200);
  });

  test("a wrong key or template id in our settings", async () => {
    vi.stubEnv("MSG91_AUTH_KEY", "somethingElse");
    expect((await post(request, { phone: PHONE })).status).toBe(502);
    await wait("1 minute");
    vi.stubEnv("MSG91_AUTH_KEY", KEY);
    vi.stubEnv("MSG91_TEMPLATE_ID", "other");
    expect((await post(request, { phone: PHONE })).status).toBe(502);
    expect(await counted()).toBe(0);
  });

  test("MSG91 cannot be reached at all", async () => {
    await post(request, { phone: "9000000002" });
    await provider.close();
    expect((await post(request, { phone: PHONE })).status).toBe(502);
    expect([await count("otp_codes"), await counted()]).toEqual([1, 1]); // the first buyer's only
    expect(log()).toContain("could not be reached");
  });

  test("refusals still count for the address, so a fault does not open the provider to a flood", async () => {
    provider.reply = () => no("No balance", "301");
    for (let i = 0; i < LIMITS.perAddressHour; i++) expect((await post(request, { phone: `90000001${String(i).padStart(2, "0")}` })).status).toBe(502);
    expect((await post(request, { phone: PHONE })).status).toBe(429);
    expect(provider.seen).toHaveLength(LIMITS.perAddressHour);
  });

  test("two browsers at once: a refusal marks its own send, not the other's", async () => {
    // The first request is refused only after the second, for the same number from another address, has been taken.
    const other = browser();
    let second: Promise<{ status: number }> | undefined;
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => {
      if (second) return real(...a);
      second = other.call(request, { method: "POST", body: { phone: PHONE }, headers: { origin: "http://localhost:3000", "user-agent": "Mozilla/5.0 (test) Safari/605", "x-forwarded-for": "203.0.113.9" } });
      expect((await second).status).toBe(200);
      return Response.json({ type: "error", message: "no", code: "301" });
    });
    expect((await post(request, { phone: PHONE })).status).toBe(502);
    expect(await q("select refused_at is not null as refused from otp_sends order by id")).toEqual([{ refused: true }, { refused: false }]);
    expect(await count("otp_codes")).toBe(1);
  });
});

describe("when the message may have gone, the code stays good, it counts, and it is never sent twice", () => {
  test.each<[string, Answer]>([
    ["no answer in time", "hang"],
    ["a cut connection", "drop"],
    ["a 503 page", { status: 503, text: "<h1>Service unavailable</h1>" }],
    ["a 200 that is not JSON", { text: "<h1>Hello</h1>" }],
  ])("%s", async (_name, answer) => {
    const limits = shortTimeouts();
    provider.reply = () => answer;
    // The page opens the code box, so a message that arrives late can be typed in.
    expect((await post(request, { phone: PHONE })).status).toBe(200);
    expect(provider.seen).toHaveLength(1);
    expect(limits).toEqual([10_000]);
    expect([await count("otp_codes"), await count("otp_sends")]).toEqual([1, 1]);
    cleanLog();
    expect((await post(request, { phone: PHONE })).status).toBe(429);
    expect((await post(verify, { phone: PHONE, code: lastCode() })).status).toBe(200);
  });
});
