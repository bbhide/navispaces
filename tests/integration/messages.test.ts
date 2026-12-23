import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { sendEmail } from "@/lib/notify";
import { CannotSend, getSender, stopUrl } from "@/lib/whatsapp";
import { shortTimeouts, standIn, watchLog, type Answer, type Seen } from "./stand-in";

let provider: Awaited<ReturnType<typeof standIn>>;
let log: () => string;
beforeEach(() => {
  log = watchLog();
});
afterEach(async () => {
  await provider.close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("WhatsApp, Meta's Cloud API", () => {
  const TOKEN = "EAAtesttoken";
  const meta = (code: number, message: string, status = 400): Answer => ({
    status,
    json: { error: { message: `(#${code}) ${message}`, type: "OAuthException", code, error_data: { messaging_product: "whatsapp", details: `about +919000000001` }, fbtrace_id: "x" } },
  });
  const taken = (message_status: string): Answer => ({
    json: { messaging_product: "whatsapp", contacts: [{ input: "+919000000001", wa_id: "919000000001" }], messages: [{ id: "wamid.x", message_status }] },
  });

  function cloudApi(r: Seen): Answer {
    if (r.method !== "POST" || r.path !== "/v23.0/1234567/messages") return meta(100, "Unsupported post request");
    if (r.headers.authorization !== `Bearer ${TOKEN}`) return meta(190, "Access token has expired", 401);
    const b = r.body;
    if (b.messaging_product !== "whatsapp" || b.recipient_type !== "individual" || b.type !== "template") return meta(100, "Invalid parameter");
    if (!/^\+91\d{10}$/.test(b.to)) return meta(131009, "Parameter value is not valid");
    if (b.template.name !== "price_alert" || b.template.language.code !== "en") return meta(132001, "Template does not exist", 404);
    const [body, ...more] = b.template.components;
    if (more.length || body.type !== "body" || body.parameters.length !== 4) return meta(132000, "Number of parameters does not match");
    for (const p of body.parameters)
      if (p.type !== "text" || !p.text || /[\n\t]| {5}/.test(p.text)) return meta(100, "Param text cannot have new-line/tab characters or more than 4 consecutive spaces");
    return taken("accepted");
  }
  const send = () => getSender()!({ phone: "9000000001", project: "Hillcrest", changes: "Rate: up;\n\tPossession:      later", url: "https://example.com/projects/x" });

  beforeEach(async () => {
    provider = await standIn("https://graph.facebook.com", cloudApi);
    vi.stubEnv("WHATSAPP_SENDER", "template");
    vi.stubEnv("WHATSAPP_API_URL", "https://graph.facebook.com/v23.0/1234567/messages");
    vi.stubEnv("WHATSAPP_API_TOKEN", TOKEN);
    vi.stubEnv("WHATSAPP_ALERT_TEMPLATE", "price_alert");
  });
  const cleanLog = () => {
    for (const secret of ["9000000001", TOKEN, "Hillcrest"]) expect(log()).not.toContain(secret);
    return log();
  };

  test("a template message in the documented form", async () => {
    expect(await send()).toBe(true);
    expect(provider.seen).toHaveLength(1);
    expect(provider.seen[0].body.template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual([
      "Hillcrest", "Rate: up; Possession: later", "https://example.com/projects/x", stopUrl(),
    ]);
    expect(log()).toBe("");
  });

  test("a message Meta holds for its quality check is theirs, and is not sent again", async () => {
    provider.reply = () => taken("held_for_quality_assessment");
    expect(await send()).toBe(true);
    expect(cleanLog()).toContain("holding it");
  });

  test.each<[string, Answer, RegExp]>([
    ["an expired token", meta(190, "Access token has expired", 401), /HTTP 401, code 190/],
    ["no permission", { status: 403, text: "" }, /HTTP 403/],
    ["a template that is not approved", meta(132001, "Template does not exist", 404), /code 132001/],
    ["a paused template", meta(132015, "Template is paused"), /code 132015/],
    ["a payment problem", meta(131042, "Business eligibility payment issue"), /code 131042/],
    ["too fast", meta(130429, "Rate limit hit", 429), /HTTP 429, code 130429/],
    ["Meta is down and says so", meta(131016, "Service unavailable", 503), /HTTP 503, code 131016/],
    ["a code we do not know", meta(999999, "New"), /code 999999/],
  ])("nothing can go to anyone: %s", async (_name, answer, reason) => {
    provider.reply = () => answer;
    const error = await send().catch((e) => e);
    expect(error).toBeInstanceOf(CannotSend);
    expect(error.message).toMatch(reason);
    for (const secret of ["9000000001", TOKEN]) expect(error.message).not.toContain(secret);
    expect(provider.seen).toHaveLength(1);
    cleanLog();
  });

  test.each<[string, Answer]>([
    ["not on WhatsApp", meta(131026, "Message undeliverable")],
    ["the same with a 200", { json: { error: { code: 131026, message: "Message undeliverable" } } }],
    ["opted out", meta(131050, "User has stopped marketing messages")],
  ])("refused for this buyer only: %s", async (_name, answer) => {
    provider.reply = () => answer;
    expect(await send()).toBe(false);
    expect(cleanLog()).toMatch(/refused for one buyer/);
  });

  test("no answer, or one we cannot read, may have gone", async () => {
    const limits = shortTimeouts();
    const unclear: Answer[] = ["hang", "drop", { status: 504, text: "Gateway time-out" }, { status: 503, text: "Busy" }, { text: "<h1>Hello</h1>" }, { json: { status: "success" } }];
    for (const answer of unclear) {
      provider.reply = () => answer;
      expect(await send()).toBe("unsure");
    }
    expect(provider.seen).toHaveLength(unclear.length);
    expect(limits).toEqual(unclear.map(() => 10_000));
    cleanLog();
  });

  test("a 200 whose body never ends may have gone", async () => {
    vi.stubGlobal("fetch", async () => new Response(new ReadableStream({ start: (c) => c.error(new DOMException("late", "TimeoutError")) }), { status: 200 }));
    expect(await send()).toBe("unsure");
  });

  test("no connection, no such name, or a bad certificate is not sent", async () => {
    await provider.close();
    await expect(send()).rejects.toThrow("could not be reached");
    for (const code of ["ENOTFOUND", "ERR_INVALID_URL", "CERT_HAS_EXPIRED", "DEPTH_ZERO_SELF_SIGNED_CERT", "ERR_TLS_CERT_ALTNAME_INVALID", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"]) {
      vi.stubGlobal("fetch", async () => { throw new TypeError("fetch failed", { cause: Object.assign(new Error(), { code }) }); });
      await expect(send()).rejects.toThrow(CannotSend);
    }
  });

  test("an address without https:// is refused before anything is sent", () => {
    for (const url of ["graph.facebook.com/v23.0/1234567/messages", "http://graph.facebook.com/v23.0/1/messages"]) {
      vi.stubEnv("WHATSAPP_API_URL", url);
      expect(() => getSender()).toThrow("WHATSAPP_API_URL");
    }
    expect(provider.seen).toEqual([]);
  });
});

describe("email to sales, Resend's form", () => {
  const KEY = "re_testkey123";
  const no = (status: number, name: string): Answer => ({ status, json: { statusCode: status, name, message: "not to sales@example.com" } });
  function resend(r: Seen): Answer {
    if (r.method !== "POST" || r.path !== "/emails") return no(404, "not_found");
    if (!r.headers["user-agent"]) return { status: 403, text: "error code: 1010" };
    if (r.headers.authorization !== `Bearer ${KEY}`) return no(401, "missing_api_key");
    const { from, to, subject, text, ...more } = r.body;
    if (!from || !to || !subject || !text || Object.keys(more).length) return no(422, "missing_required_field");
    return { json: { id: "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794" } };
  }
  const send = () => sendEmail({ to: "sales@example.com", subject: "A buyer asked for a call back", text: "Open the lead" });

  beforeEach(async () => {
    provider = await standIn("https://api.resend.com", resend);
    vi.stubEnv("EMAIL_API_URL", "https://api.resend.com/emails");
    vi.stubEnv("EMAIL_API_KEY", KEY);
    vi.stubEnv("EMAIL_FROM", "Site <alerts@example.com>");
  });

  test("a message in the documented form", async () => {
    expect(await send()).toBe(true);
    provider.reply = () => ({ status: 202, text: "" }); // providers that answer with nothing
    expect(await send()).toBe(true);
    expect(log()).toBe("");
  });

  test.each<[string, Answer, RegExp]>([
    ["a wrong key", no(401, "missing_api_key"), /HTTP 401, missing_api_key/],
    ["a sender domain that is not verified", no(403, "validation_error"), /HTTP 403, validation_error/],
    ["the daily limit", no(429, "daily_quota_exceeded"), /daily_quota_exceeded/],
    ["their fault", no(500, "application_error"), /HTTP 500/],
    ["an error with a 200", { json: { error: "sales@example.com is blocked" } }, /HTTP 200/],
    ["another provider's no with a 200", { json: { status: "fail", hasError: true } }, /HTTP 200/],
  ])("not sent: %s", async (_name, answer, reason) => {
    provider.reply = () => answer;
    expect(await send()).toBe(false);
    expect(provider.seen).toHaveLength(1);
    expect(log()).toMatch(reason);
    for (const secret of ["sales@example.com", KEY]) expect(log()).not.toContain(secret);
  });

  test("no answer ends in time, as an error the callers take for not sent", async () => {
    const limits = shortTimeouts();
    provider.reply = () => "hang";
    await expect(send()).rejects.toThrow();
    expect(limits).toEqual([10_000]);
  });
});
