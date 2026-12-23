import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST as exportCsv } from "@/app/api/desk/export/route";
import { POST as addNote } from "@/app/api/desk/leads/[id]/notes/route";
import { POST as reveal } from "@/app/api/desk/leads/[id]/reveal/route";
import { GET as detail, PATCH as patch } from "@/app/api/desk/leads/[id]/route";
import { GET as desk } from "@/app/api/desk/route";
import { q, seed } from "@/lib/db";
import { rescoreLead } from "@/lib/score";
import { call, freshDb } from "../helpers";
import { addEvent, addLead, audits, signIn } from "./helpers";

let me: number;
beforeEach(async () => {
  await freshDb();
  me = await signIn("sales");
});
afterEach(() => vi.unstubAllEnvs());

const ids = (r: { json: { leads: { id: string }[] } }) => r.json.leads.map((l) => l.id);
/** Writes are only taken from our own pages. */
const headers = { origin: "http://localhost:3000" };
const on = (id: string, body: unknown = {}) => ({ params: { id }, body, headers });

test("lists sample leads best score first, with numbers masked", async () => {
  await seed();
  const res = await call(desk);
  expect(res.status).toBe(200);
  expect(res.json.total).toBe(5);
  const scores = res.json.leads.map((l: { score: number }) => l.score);
  expect(scores[0]).toBeGreaterThan(0);
  expect(scores).toEqual([...scores].sort((a, b) => b - a));
  expect(res.text).not.toMatch(/\b9000000\d{3}\b/);
  expect(res.json.leads[0].phone).toMatch(/^90xxxxxx\d\d$/);
});

test("sends one page at a time", async () => {
  await q("insert into leads (id, phone) select 'l' || i, (9000001000 + i)::text from generate_series(1, 60) i");
  const first = await call(desk);
  const second = await call(desk, { url: "/api/desk?page=2" });
  expect([first.json.leads.length, second.json.leads.length, first.json.total]).toEqual([50, 10, 60]);
  expect(new Set([...ids(first), ...ids(second)]).size).toBe(60);
});

test("filters by status, owner, last digits and project", async () => {
  await addLead("a", "9000001234", { events: [["project_view", "hillcrest-kharghar"]] });
  await addLead("b", "9000005678");
  await q("update leads set status = 'contacted', owner_id = $1 where id = 'b'", [me]);
  const get = async (query: string) => ids(await call(desk, { url: `/api/desk?${query}` }));
  expect(await get("status=contacted")).toEqual(["b"]);
  expect(await get("owner=none")).toEqual(["a"]);
  expect(await get(`owner=${me}`)).toEqual(["b"]);
  expect(await get("search=234")).toEqual(["a"]);
  expect(await get("search=Hillcrest+Kharghar")).toEqual(["a"]);
  // Longer endings would let someone spell out a masked number without a reveal.
  expect((await call(desk, { url: "/api/desk?search=01234" })).status).toBe(400);
  expect((await call(desk, { url: "/api/desk?status=nope" })).status).toBe(400);
  expect((await call(desk, { url: "/api/desk?since=nope" })).status).toBe(400);
});

test("since returns only the leads that changed", async () => {
  await addLead("a", "9000000001");
  await addLead("b", "9000000002");
  await call(desk); // scores both
  await q("update leads set changed_at = now() - interval '1 hour'");
  const { cursor } = (await call(desk)).json;
  const again = () => call(desk, { url: `/api/desk?since=${encodeURIComponent(cursor)}` });
  expect(ids(await again())).toEqual([]);
  await addEvent("b", "cost_sheet", "hillcrest-kharghar");
  await rescoreLead("b");
  const res = await again();
  expect(ids(res)).toEqual(["b"]);
  expect(res.json.leads[0].score).toBe(20);
  expect(res.json.total).toBe(2);
});

test("rescoreLead stores the score, its reasons and when the lead was last seen", async () => {
  await addLead("a", "9000000001", { events: [["callback"], ["compare"], ["long_view", "hillcrest-kharghar"]] });
  await rescoreLead("a");
  const [row] = await q<{ score: number; score_reasons: { points: number }[]; last_seen_at: Date }>("select * from leads");
  expect(row.score).toBe(55);
  expect(row.score_reasons.map((r) => r.points)).toEqual([40, 10, 5]);
  expect(row.last_seen_at).toBeInstanceOf(Date);
  await rescoreLead("nobody"); // a lead deleted in the meantime is not an error
});

test("status, owner and notes are saved and audited", async () => {
  await addLead("a", "9000000001");
  const res = await call(patch, { method: "PATCH", ...on("a", { status: "contacted", ownerId: me }) });
  expect(res.json.lead).toMatchObject({ status: "contacted", ownerId: me, ownerName: "Test sales" });
  expect((await call(addNote, on("a", { text: "  Wants a high floor. " }))).status).toBe(201);
  const seen = await call(detail, { params: { id: "a" } });
  expect(seen.json.notes).toMatchObject([{ author: "Test sales", text: "Wants a high floor." }]);

  const who = "sales@example.com";
  expect(await audits("lead_status")).toEqual([{ who, target: "lead:a", detail: { from: "new", to: "contacted" } }]);
  expect(await audits("lead_owner")).toEqual([{ who, target: "lead:a", detail: { from: null, to: me } }]);
  expect(await audits("lead_note")).toMatchObject([{ who, target: "lead:a" }]);
  expect(await audits("lead_view")).toMatchObject([{ who, target: "lead:a" }]);
  await expect(q("update lead_notes set body = 'x'")).rejects.toThrow("cannot be changed");
});

test("a bad change is refused whole", async () => {
  await addLead("a", "9000000001");
  const data = await signIn("data");
  await signIn("sales");
  const change = (body: unknown, id = "a") => call(patch, { method: "PATCH", ...on(id, body) });
  expect((await change({ status: "won" })).status).toBe(400);
  expect((await change({ status: "lost", ownerId: data })).status).toBe(400);
  expect((await change({ status: "lost" }, "nobody")).status).toBe(404);
  expect(await q("select status, owner_id from leads")).toEqual([{ status: "new", owner_id: null }]);
  expect(await audits("lead_status")).toEqual([]);
  // A form on another website cannot send JSON without asking first.
  const form = await call(patch, { method: "PATCH", params: { id: "a" }, body: '{"status":"lost"}', headers: { ...headers, "content-type": "text/plain" } });
  expect(form.status).toBe(400);
});

test("the full number comes only from reveal, which is audited", async () => {
  await addLead("a", "9000000001");
  const res = await call(reveal, on("a"));
  expect(res.json).toEqual({ phone: "9000000001" });
  expect(await audits("lead_reveal")).toEqual([{ who: "sales@example.com", target: "lead:a", detail: null }]);
});

test.each([
  ["window_closed", { enquiryDaysAgo: 7.01 }],
  ["window_closed", { enquiryDaysAgo: null }],
  ["no_consent", { consent: false }],
])("reveal is refused: %s %o", async (reason, options) => {
  await addLead("a", "9000000001", options);
  const res = await call(reveal, on("a"));
  expect(res.status).toBe(403);
  expect(res.json.reason).toBe(reason);
  expect(res.json.error).toBeTruthy();
  expect(res.text).not.toContain("9000000001");
  expect(await audits("lead_reveal")).toEqual([]);
  expect(await audits("lead_reveal_refused")).toMatchObject([{ target: "lead:a", detail: { reason } }]);
  const { lead } = (await call(detail, { params: { id: "a" } })).json;
  expect(lead.contact).toEqual({ ok: false, text: res.json.error });
});

test("a lead just inside the window can be revealed", async () => {
  await addLead("a", "9000000001", { enquiryDaysAgo: 6.99 });
  expect((await call(reveal, on("a"))).status).toBe(200);
});

test("only an admin can export, and the export is audited with numbers masked", async () => {
  await addLead("a", "9000000001", { events: [["project_view", "hillcrest-kharghar"]] });
  await addLead("b", "9000000002");
  await q("update leads set status = 'lost' where id = 'b'");
  expect((await call(exportCsv, { body: {}, headers })).status).toBe(403);
  expect(await audits("lead_export")).toEqual([]);

  await signIn("admin");
  const res = await call(exportCsv, { body: { status: "new" }, headers });
  expect(res.headers.get("content-type")).toContain("text/csv");
  expect(res.text.trim().split("\r\n")).toHaveLength(2);
  expect(res.text).toContain("90xxxxxx01");
  expect(res.text).not.toContain("9000000001");
  expect(await audits("lead_export")).toMatchObject([{ who: "admin@example.com", detail: { rows: 1, status: "new" } }]);
});

test("deleting a lead takes its notes and callbacks with it", async () => {
  await addLead("a", "9000000001");
  await call(addNote, on("a", { text: "Hello" }));
  await q("insert into callback_requests (lead_id) values ('a')");
  await q("delete from leads where id = 'a'");
  expect(await q("select id from lead_notes union all select id from callback_requests")).toEqual([]);
  expect((await call(detail, { params: { id: "a" } })).status).toBe(404);
});

test.each([
  ["another site", { origin: "https://elsewhere.example" }],
  ["no origin", {}],
])("a write from %s is refused", async (_name, from) => {
  await addLead("a", "9000000001");
  await signIn("admin");
  const send = { params: { id: "a" }, body: { status: "lost", text: "x" }, headers: from as Record<string, string> };
  expect((await call(patch, { method: "PATCH", ...send })).status).toBe(403);
  for (const write of [reveal, addNote, exportCsv]) expect((await call(write, send)).status).toBe(403);
  expect(await q("select status from leads")).toEqual([{ status: "new" }]);
});

test("a sales user sees interest by project, and the list names the top one", async () => {
  await addLead("a", "9000000001", { events: [["project_view", "hillcrest-kharghar"], ["project_view", "hillcrest-kharghar"], ["project_view", "karnala-heights-panvel"]] });
  await addEvent("a", "dwell", "karnala-heights-panvel", { seconds: 420 });
  await addEvent("a", "tool", "karnala-heights-panvel", { tool: "calculator" });
  await addEvent("a", "tool", "karnala-heights-panvel", { tool: "map" });
  const { interest, lead } = (await call(detail, { params: { id: "a" } })).json;
  expect(interest).toMatchObject([
    { project: "Karnala Heights", level: "High", visits: 1, days: 1, seconds: 420, tools: [{ tool: "calculator", count: 1 }, { tool: "map", count: 1 }] },
    { project: expect.stringContaining("Hillcrest"), level: "Low", visits: 2, days: 1, seconds: 0, tools: [] },
  ]);
  expect(Number.isNaN(Date.parse(interest[0].lastSeen))).toBe(false);
  expect(lead.reasons).toEqual([{ label: "Read Karnala Heights for 7 minutes", points: 3 }, { label: "Used 2 tools", points: 4 }]);
  const [first] = (await call(desk)).json.leads;
  expect([first.projects[0], first.interest]).toEqual(["Karnala Heights", "High"]);

  await addLead("b", "9000000002");
  expect((await call(detail, { params: { id: "b" } })).json.interest).toEqual([]);
  await signIn("data");
  expect((await call(detail, { params: { id: "a" } })).status).toBe(403);
});
