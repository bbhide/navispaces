import { execFile } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { POST as callback } from "@/app/api/callback/route";
import { POST as consentRoute } from "@/app/api/consent/route";
import { POST as job } from "@/app/api/crm/sync/route";
import { GET as detail } from "@/app/api/desk/leads/[id]/route";
import { POST as deleteMe } from "@/app/api/me/delete/route";
import { POST as request } from "@/app/api/otp/request/route";
import { POST as verify } from "@/app/api/otp/verify/route";
import { queueAll, syncCrm } from "@/lib/crm";
import { q, seed } from "@/lib/db";
import { createSession, record, setSessionCookie } from "@/lib/session";
import { fieldMap } from "@/lib/telecrm";
import { addLead, audits, signIn } from "../desk/helpers";
import { call, freshDb, resetCookies } from "../helpers";
import { shortTimeouts, standIn, watchLog } from "../integration/stand-in";
import { ENTERPRISE, ORIGIN, TOKEN, workspace } from "./telecrm-stand-in";

const PHONE = "9812345670";
const SLUG = "hillcrest-kharghar";
const headers = { origin: "http://localhost:3000", "user-agent": "Mozilla/5.0 (test) Safari/605" };
let crm: ReturnType<typeof workspace>;
let server: Awaited<ReturnType<typeof standIn>>;
let log: () => string;

beforeEach(async () => {
  await freshDb();
  resetCookies();
  vi.stubEnv("CRM_SENDER", "telecrm");
  vi.stubEnv("TELECRM_ENTERPRISE_ID", ENTERPRISE);
  vi.stubEnv("TELECRM_TOKEN", TOKEN);
  vi.stubEnv("TELECRM_FIELDS", "");
  vi.stubEnv("TELECRM_ACTION_CODE", "");
  crm = workspace();
  server = await standIn(ORIGIN, crm.reply);
  log = watchLog();
});
afterEach(async () => {
  // Whatever happened, the log holds no number, no key and no project.
  for (const secret of [PHONE, TOKEN, "hillcrest", "Hillcrest"]) expect(log()).not.toContain(secret);
  await server.close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const row = async (id = "a") => (await q("select * from crm_sync where lead_id = $1", [id]))[0];
/** As if the minute, or the wait after a refusal, had passed. */
const sync = async () => {
  await q("update crm_sync set next_try_at = now() where status = 'pending'");
  return syncCrm();
};
const act = (type: string, slug: string | null = SLUG, meta: object | null = null, id = "a") => record(`visitor-${id}`, type, slug, meta);
const state = async (id = "a") => (await call(detail, { params: { id } })).json.crm;
const asBuyer = (id = "a") => call(async () => (await setSessionCookie(await createSession(q, id)), new Response(null, { status: 204 })));
/** A lead already in the CRM. */
async function sentLead() {
  await addLead("a", PHONE);
  await act("cost_sheet");
  expect(await sync()).toMatchObject({ sent: 1, waiting: 0 });
}

test("a new lead is sent once, in the documented form, through the site's own sign-in", async () => {
  const asked = await call(request, { method: "POST", headers, body: { phone: PHONE } });
  await call(verify, { method: "POST", headers, body: { phone: PHONE, code: asked.json.demoCode, consentContact: true } });
  expect((await syncCrm()).sent).toBe(0); // a minute is left for more to happen
  expect(await sync()).toEqual({ sent: 1, stopped: 0, refused: 0, waiting: 0 });
  expect(await sync()).toMatchObject({ sent: 0, waiting: 0 });

  expect(server.seen).toHaveLength(1);
  const [{ body, headers: sentHeaders, path }] = server.seen;
  expect([path, sentHeaders.authorization]).toEqual([`/enterprise/${ENTERPRISE}/autoupdatelead`, `Bearer ${TOKEN}`]);
  expect(Object.keys(body)).toEqual(["fields"]);
  expect(body.fields).toMatchObject({ phone: `91${PHONE}`, lead_score: 0, call_back_requested: false, contact_source: "NaviSpaces" });
  // Left out, so that nothing the team typed or ticked is overwritten.
  for (const name of ["name", "email", "status", "do_not_contact", "top_project"]) expect(body.fields).not.toHaveProperty(name);
  expect(crm.leads.get(`91${PHONE}`)).toEqual(body.fields); // no field was dropped for its name or type

  const [{ lead_id, crm_lead_id }] = await q("select lead_id, crm_lead_id from crm_sync");
  expect(crm_lead_id).toBe("603d2b2f9b1e8a001c8e4f5c");
  expect(await audits("crm_first_send")).toEqual([{ who: "system", target: `lead:${lead_id}`, detail: { to: "TeleCRM" } }]);
});

test("every fact reaches a field of the right type, and many events make one send", async () => {
  await addLead("a", PHONE);
  await act("project_view");
  await act("cost_sheet");
  await act("callback", SLUG, { channel: "call" });
  await act("tool", SLUG, { tool: "map" });
  await sync();
  expect(server.seen).toHaveLength(1);
  const { fields } = server.seen[0].body;
  expect(crm.leads.get(`91${PHONE}`)).toEqual(fields);
  expect(fields).toMatchObject({
    lead_score: 62, interest_level: "High", call_back_requested: true, cost_sheet_downloaded: true, navispaces_link: "http://localhost:3000/desk?lead=a",
    score_reasons: "Asked to be contacted (+40); Downloaded a cost sheet (+20); Used 1 tool (+2)",
  });
  expect(fields.projects_viewed).toEqual([fields.top_project]);
  expect(fields.call_back_project).toBe(fields.top_project);
  expect(fields.contact_consent).toMatch(/^Can be contacted until \d/);
});

test("a visit that changes nothing is not sent, and a change of score is, once", async () => {
  await sentLead();
  await act("filter", null);
  expect((await row()).status).toBe("sent");
  await act("login", null); // queued, but there is nothing new to say
  expect((await row()).status).toBe("pending");
  expect(await sync()).toMatchObject({ sent: 0, waiting: 0 });
  await act("save");
  expect(await sync()).toMatchObject({ sent: 1 });
  expect(await sync()).toMatchObject({ sent: 0 });
  expect(server.seen).toHaveLength(2);
  expect(await audits("crm_first_send")).toHaveLength(1);
});

test("something that happens during a send is sent next time", async () => {
  await addLead("a", PHONE);
  await act("cost_sheet");
  await syncCrm(async () => ({ id: "x" })); // not due yet
  await q("update crm_sync set next_try_at = now()");
  await syncCrm(async () => (await act("save"), { id: "x" }));
  expect((await row()).status).toBe("pending");
  expect(await sync()).toMatchObject({ sent: 1, waiting: 0 });
  expect(server.seen[0].body.fields.lead_score).toBe(30);
});

describe("who may not be contacted", () => {
  test("withdrawn consent sends one update, then nothing until they agree and ask again", async () => {
    await sentLead();
    await asBuyer();
    await call(consentRoute, { method: "POST", headers, body: { contact: false } });
    await signIn("sales");
    expect((await state()).text).toBe("Waiting to tell TeleCRM not to contact them");
    expect(await sync()).toMatchObject({ sent: 1, stopped: 1 });
    expect(server.seen[1].body).toEqual({ fields: { phone: `91${PHONE}`, contact_consent: "Do not contact. They withdrew their consent.", do_not_contact: true } });
    expect(await state()).toEqual({ text: "TeleCRM told not to contact them", at: expect.any(String) });
    await act("save");
    expect(await sync()).toMatchObject({ sent: 0, waiting: 0 });

    await call(consentRoute, { method: "POST", headers, body: { contact: true } });
    expect(await sync()).toMatchObject({ sent: 0 }); // no enquiry since
    await call(callback, { method: "POST", headers, body: { slug: SLUG, channel: "call" } });
    expect(await sync()).toMatchObject({ sent: 1, stopped: 0 });
    expect(crm.leads.get(`91${PHONE}`)).toMatchObject({ do_not_contact: false, call_back_requested: true });
  });

  test("a window that closes sends nothing more, and does not tell the CRM to stop", async () => {
    await signIn("sales");
    await sentLead();
    await q("update leads set last_enquiry_at = now() - interval '8 days'");
    expect(await syncCrm()).toMatchObject({ sent: 0, stopped: 0, waiting: 0 });
    // A change of score after the window closed is not sent either.
    await q("insert into crm_sync (lead_id, reason, next_try_at) select id, 'score', now() from leads on conflict (lead_id) do update set status = 'pending', version = crm_sync.version + 1, next_try_at = now()");
    expect(await syncCrm()).toMatchObject({ sent: 0, stopped: 0, waiting: 0 });
    expect(server.seen).toHaveLength(1);
    expect(crm.leads.get(`91${PHONE}`)?.do_not_contact).not.toBe(true);
    expect((await state()).text).toBe("Sent to TeleCRM. No more updates: the seven-day window has closed");
  });

  test("a withdrawal after the window closed is still told", async () => {
    await sentLead();
    await q("update leads set last_enquiry_at = now() - interval '8 days', consent_contact = false");
    expect(await syncCrm()).toMatchObject({ sent: 1, stopped: 1 });
    expect(server.seen[1].body.fields.contact_consent).toBe("Do not contact. They withdrew their consent.");
    expect(crm.leads.get(`91${PHONE}`)).toMatchObject({ do_not_contact: true });
    expect(await syncCrm()).toMatchObject({ sent: 0, waiting: 0 });
  });

  test("no consent, a closed window and sample leads are never sent", async () => {
    await signIn("sales");
    await addLead("a", PHONE, { consent: false });
    await addLead("b", "9812345671", { enquiryDaysAgo: 8 });
    await seed();
    await act("cost_sheet");
    await act("cost_sheet", SLUG, null, "b");
    await record("sample-visitor-4", "save", SLUG);
    expect(await row("sample-4")).toBeUndefined();
    expect(await queueAll(false)).toEqual({ contactable: 0, queued: 0 });
    expect(await sync()).toMatchObject({ sent: 0, waiting: 0 });
    expect(server.seen).toEqual([]);
    expect(await state()).toEqual({ text: "Not sent: do not contact" });
    expect(await state("b")).toEqual({ text: "Not sent: the seven-day window has closed" });
    expect(await state("sample-4")).toBeNull();
    expect(await audits("crm_first_send")).toEqual([]);
  });

  test("a buyer who deletes their data is marked in the CRM, and nothing is kept here", async () => {
    await sentLead();
    await asBuyer();
    expect((await call(deleteMe, { method: "POST", headers })).status).toBe(200);
    expect(crm.leads.get(`91${PHONE}`)).toMatchObject({ do_not_contact: true });
    expect(await q("select 1 from crm_sync")).toEqual([]);
  });

  test("if that cannot be told, the log says which lead to mark by hand", async () => {
    await sentLead();
    await asBuyer();
    server.reply = () => ({ status: 403, text: "NOT_AUTHORIZED" });
    expect((await call(deleteMe, { method: "POST", headers })).status).toBe(200);
    expect(log()).toMatch(/NOT TOLD that lead a deleted their data/);
  });
});

describe("faults", () => {
  test.each<[string, Parameters<typeof standIn>[1], RegExp, string, boolean]>([
    ["a bad key, or a Sync one", () => ({ status: 403, text: "NOT_AUTHORIZED" }), /must be an Async token/, "key", false],
    ["too many requests", () => ({ status: 429, text: "Too Many Requests" }), /limit of requests/, "limit", false],
    ["TeleCRM is down", () => ({ status: 503, text: "x" }), /HTTP 503/, "http_503", true],
    ["a wrong address", () => ({ status: 404, text: "x" }), /HTTP 404/, "http_404", false],
    ["a page that is not JSON", () => ({ text: "<html>" }), /names no stored lead/, "unreadable", true],
    ["a cut connection", () => "drop", /did not answer/, "no_answer", true],
    ["no answer", () => "hang", /did not answer/, "no_answer", true],
  ])("%s stops the run and uses no attempt", async (_name, reply, words, code, mayHaveGone) => {
    const asked = shortTimeouts();
    await addLead("a", PHONE);
    await addLead("b", "9812345671");
    await act("cost_sheet");
    await act("cost_sheet", SLUG, null, "b");
    server.reply = reply;
    const r = await sync();
    expect(r).toMatchObject({ sent: 0, refused: 0, waiting: 2 });
    expect(r.problem).toMatch(words);
    expect(server.seen).toHaveLength(1);
    expect(asked).toEqual([10_000]);
    const [tried] = await q("select * from crm_sync where last_error is not null");
    expect(tried).toMatchObject({ status: "pending", attempts: 0, last_error: code });
    // A number that may have got through counts as given away, so a later "do not contact" goes too.
    expect((await audits("crm_first_send")).length).toBe(mayHaveGone ? 1 : 0);
    expect(tried.first_sent_at !== null).toBe(mayHaveGone);

    server.reply = crm.reply;
    expect(await sync()).toMatchObject({ sent: 2, waiting: 0 });
  });

  test("a 200 that says Error is a refusal of that lead: three tries, then no more", async () => {
    await signIn("sales");
    await addLead("a", PHONE);
    await addLead("b", "9812345671");
    await act("cost_sheet");
    await act("cost_sheet", SLUG, null, "b");
    server.reply = (r) =>
      r.body.fields.phone === `91${PHONE}`
        ? { json: { index: 0, uniqueIdentifier: `91${PHONE}`, modifiedLeadIds: [], status: "Error", errorMessage: `LEAD_LOCKED for ${PHONE}` } }
        : crm.reply(r);
    expect(await sync()).toMatchObject({ sent: 1, refused: 1, waiting: 1 });
    expect(await row()).toMatchObject({ attempts: 1, last_error: "LEAD_LOCKED" });
    expect((await state()).text).toBe("Waiting to send. The last try failed: TeleCRM refused it (LEAD_LOCKED)");
    expect((await syncCrm()).refused).toBe(0); // it waits ten minutes
    await sync();
    await sync();
    expect(await row()).toMatchObject({ status: "failed", first_sent_at: null });
    expect(await state()).toEqual({ text: "Failed: TeleCRM refused this lead (LEAD_LOCKED)" });
    expect(await sync()).toMatchObject({ refused: 0, waiting: 0 });
    expect(server.seen).toHaveLength(4);
    server.reply = crm.reply;
    await act("save"); // something new is a new start
    expect(await sync()).toMatchObject({ sent: 1 });
  });

  test("a refused do-not-contact update is not tried for ever, and the desk says to do it by hand", async () => {
    await signIn("sales");
    await sentLead();
    await q("update leads set consent_contact = false");
    server.reply = () => ({ status: 400, text: "INVALID_AUTO_UPDATE_LEAD_BODY" });
    for (let i = 0; i < 5; i++) await sync();
    expect(server.seen).toHaveLength(4);
    expect((await state()).text).toMatch(/Mark it there by hand \(INVALID_AUTO_UPDATE_LEAD_BODY\)/);
  });

  test("five refusals in a row stop the run", async () => {
    for (let i = 0; i < 7; i++) {
      await addLead(`l${i}`, `981234568${i}`);
      await act("cost_sheet", SLUG, null, `l${i}`);
    }
    server.reply = () => ({ status: 400, text: "INVALID_AUTO_UPDATE_LEAD_BODY" });
    expect(await sync()).toMatchObject({ refused: 5, waiting: 7, problem: expect.stringMatching(/5 leads in a row/) });
  });

  test("a workspace with another identifier would drop the lead in silence, so the run stops", async () => {
    await addLead("a", PHONE);
    await act("cost_sheet");
    const other = workspace("mobile");
    server.reply = other.reply;
    expect((await sync()).problem).toMatch(/lead identifier/);
    vi.stubEnv("TELECRM_FIELDS", '{"phone": "mobile"}');
    expect(await sync()).toMatchObject({ sent: 1 });
    expect(other.leads.get(`91${PHONE}`)).toMatchObject({ mobile: `91${PHONE}` });
  });
});

describe("settings", () => {
  test("the map renames, retypes and leaves out", async () => {
    vi.stubEnv("TELECRM_FIELDS", '{"score": "Heat", "projects": {"name": "seen", "type": "text"}, "lastSeen": {"name": "seen_at", "type": "text"}, "reasons": null, "costSheet": {"name": "sheet", "type": "text"}}');
    await addLead("a", PHONE);
    await act("cost_sheet");
    await sync();
    const { fields } = server.seen[0].body;
    expect(fields).toMatchObject({ Heat: 20, seen: fields.top_project, sheet: "Yes", seen_at: expect.stringMatching(/20\d\d/) });
    for (const name of ["lead_score", "score_reasons", "projects_viewed"]) expect(fields).not.toHaveProperty(name);
  });

  test.each([
    ["{", /not valid JSON/], ["[]", /JSON object/], ['{"nmae": "x"}', /do not have: nmae/], ['{"phone": null}', /cannot leave out phone/],
    ['{"doNotContact": null}', /cannot leave out/], ['{"score": {"name": "x", "type": "date"}}', /number or text/], ['{"score": "top_project"}', /two facts/], ['{"score": ""}', /no field name/],
  ])("a wrong map is refused: %s", (text, words) => expect(() => fieldMap(text)).toThrow(words));

  test("a missing or wrong setting stops the run before any lead is touched", async () => {
    await addLead("a", PHONE);
    await act("cost_sheet");
    for (const [name, value, words] of [
      ["TELECRM_TOKEN", "", /not set/], ["TELECRM_FIELDS", "{", /not valid JSON/], ["TELECRM_ACTION_CODE", "PAYMENT", /number/], ["CRM_SENDER", "telcrm", /must be telecrm/],
    ] as const) {
      const before = process.env[name];
      vi.stubEnv(name, value);
      expect((await sync()).problem).toMatch(words);
      vi.stubEnv(name, before);
    }
    // In production the privacy notice must name the company first.
    vi.stubEnv("NODE_ENV", "production");
    expect((await sync()).problem).toMatch(/CRM_PROVIDER_NAME/);
    vi.stubEnv("CRM_SENDER", "log");
    expect((await sync()).problem).toMatch(/must be telecrm in production/);
    expect(server.seen).toEqual([]);
    expect(await row()).toMatchObject({ attempts: 0, status: "pending" });
  });

  test("a call back and a cost sheet become one timeline entry, once", async () => {
    vi.stubEnv("TELECRM_ACTION_CODE", "1001");
    await addLead("a", PHONE);
    await act("cost_sheet");
    await act("callback");
    server.reply = () => "drop";
    await sync(); // it may have arrived, so the entry is not repeated
    expect(server.seen[0].body.actions).toEqual([{ type: "ACTION_1001", fields: { note: expect.stringMatching(/^Downloaded a cost sheet.*\. Asked for a call back/) } }]);
    server.reply = crm.reply;
    await sync();
    expect(crm.timeline).toEqual([]);
    await act("callback"); // the facts are the same, but they asked again
    expect(await sync()).toMatchObject({ sent: 1 });
    expect(crm.timeline).toHaveLength(1);
  });

  test("off: nothing is queued, sent or shown", async () => {
    vi.stubEnv("CRM_SENDER", "");
    await signIn("sales");
    await addLead("a", PHONE);
    await act("cost_sheet");
    expect(await row()).toBeUndefined();
    expect(await syncCrm()).toMatchObject({ off: true });
    expect(await state()).toBeNull();
  });
});

test("the job needs its key, and the back-fill counts before it queues", async () => {
  await signIn("sales");
  await addLead("a", PHONE, { events: [["cost_sheet", SLUG]] });
  await addLead("b", "9812345671", { consent: false });
  await q("update leads set last_seen_at = created_at"); // else opening it on the desk scores it, which queues it
  expect(await state()).toEqual({ text: "Not sent to TeleCRM yet" });
  const run = (body: object, key = "k") => call(job, { method: "POST", headers: { "x-job-key": key }, body });
  expect((await run({})).status).toBe(503);
  vi.stubEnv("JOB_KEY", "k");
  expect((await run({}, "wrong")).status).toBe(401);
  expect((await run({ all: true, dryRun: true })).json).toEqual({ contactable: 1, queued: 1 });
  expect(await row()).toBeUndefined();
  expect((await run({ all: true, dryRun: false })).json).toEqual({ contactable: 1, queued: 1 });
  expect((await state()).text).toBe("Waiting to send");
  expect((await run({})).json).toMatchObject({ sent: 1 });
  expect(server.seen[0].body.fields.lead_score).toBe(20); // it had never been scored
  expect(await state()).toEqual({ text: "Sent to TeleCRM", at: expect.any(String) });
});

test("the timer's script passes its options on, and fails with the reason when a run stops", async () => {
  const asked: unknown[] = [];
  const app = createServer(async (req, res) => {
    let text = "";
    for await (const part of req) text += part;
    asked.push([req.url, req.headers["x-job-key"], JSON.parse(text)]);
    res.end(JSON.stringify(asked.length === 1 ? { contactable: 3, queued: 2 } : { sent: 1, stopped: 0, refused: 0, waiting: 4, problem: "TeleCRM did not answer" }));
  });
  await new Promise<void>((done) => app.listen(0, "127.0.0.1", done));
  const run = (...args: string[]) =>
    new Promise<{ code: number; out: string }>((done) =>
      execFile(process.execPath, ["scripts/sync-crm.mjs", ...args], { env: { ...process.env, JOB_KEY: "k", APP_URL: `http://127.0.0.1:${(app.address() as AddressInfo).port}` } },
        (e, stdout, stderr) => done({ code: e ? Number(e.code) : 0, out: stdout + stderr })));
  try {
    expect(await run("--all", "--dry-run")).toEqual({ code: 0, out: "3 lead(s) may be contacted. 2 would be queued.\n" });
    const stopped = await run();
    expect(stopped.code).toBe(1);
    expect(stopped.out).toContain("The CRM sync stopped: TeleCRM did not answer. 4 waiting");
    expect((await run("--dry-run")).code).toBe(1);
    expect(asked).toEqual([["/api/crm/sync", "k", { all: true, dryRun: true }], ["/api/crm/sync", "k", { all: false, dryRun: false }]]);
  } finally {
    app.close();
  }
});

test("the privacy notice names the CRM only when one is set", async () => {
  const notice = async (name: string) => {
    vi.stubEnv("CRM_PROVIDER_NAME", name);
    vi.resetModules();
    const { default: Privacy } = await import("@/app/privacy/page");
    const { prerender } = await import("react-dom/static");
    return new Response((await prerender(Privacy())).prelude).text();
  };
  expect(await notice("")).not.toContain("customer management service");
  expect(await notice("TeleCRM")).toMatch(/customer management service, (<!-- -->)?TeleCRM/);
});
