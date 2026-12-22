import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST as escalate } from "@/app/api/desk/escalate/route";
import { POST as reveal } from "@/app/api/desk/leads/[id]/reveal/route";
import { q } from "@/lib/db";
import { escalateCallbacks, notifyCallback, workingMinutes, type Message } from "@/lib/notify";
import { call, freshDb } from "../helpers";
import { addEvent, addLead, signIn } from "./helpers";

const ist = (s: string) => new Date(`${s}:00+05:30`);
let sent: Message[];
const send = async (m: Message) => {
  sent.push(m);
  return true;
};
const to = () => sent.map((m) => m.to);

beforeEach(async () => {
  await freshDb();
  sent = [];
  await signIn("admin");
  await addLead("a", "9000000001");
  await addEvent("a", "callback", "hillcrest-kharghar", { channel: "whatsapp" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const requestedAt = (when: string) => q("update callback_requests set requested_at = $1", [ist(when).toISOString()]);

test("an unowned lead goes to the admins, without the number", async () => {
  await notifyCallback("a", send);
  expect(to()).toEqual(["admin@example.com"]);
  expect(sent[0].subject).toContain("WhatsApp chat about ");
  expect(sent[0].text).toContain("/desk?lead=a");
  expect(JSON.stringify(sent)).not.toContain("9000000001");
  await notifyCallback("a", send); // pressed again while waiting
  expect(sent).toHaveLength(1);
});

test("an owned lead goes to its owner", async () => {
  const owner = await signIn("sales");
  await q("update leads set owner_id = $1", [owner]);
  await notifyCallback("a", send);
  expect(to()).toEqual(["sales@example.com"]);
});

test("working minutes count only 10:00 to 19:00 in India", () => {
  expect(workingMinutes(ist("2026-12-01T12:00"), ist("2026-12-01T12:30"))).toBe(30);
  expect(workingMinutes(ist("2026-12-01T18:45"), ist("2026-12-02T10:15"))).toBe(30);
  expect(workingMinutes(ist("2026-12-01T21:00"), ist("2026-12-02T09:59"))).toBe(0);
  expect(workingMinutes(ist("2026-12-01T09:00"), ist("2026-12-02T20:00"))).toBe(1080);
});

test("escalates once, after 30 working minutes", async () => {
  await notifyCallback("a", send);
  await requestedAt("2026-12-01T18:45");
  sent = [];
  expect(await escalateCallbacks(ist("2026-12-01T18:59"), send)).toBe(0);
  expect(await escalateCallbacks(ist("2026-12-01T23:00"), send)).toBe(0);
  expect(await escalateCallbacks(ist("2026-12-02T10:14"), send)).toBe(0);
  expect(await escalateCallbacks(ist("2026-12-02T10:15"), send)).toBe(1);
  expect(await escalateCallbacks(ist("2026-12-02T11:00"), send)).toBe(0);
  expect(to()).toEqual(["admin@example.com"]);
});

test("opening the number answers the request, so it is not escalated", async () => {
  await notifyCallback("a", send);
  await requestedAt("2026-12-01T12:00");
  expect((await call(reveal, { params: { id: "a" }, body: {}, headers: { origin: "http://localhost:3000" } })).status).toBe(200);
  expect(await escalateCallbacks(ist("2026-12-01T13:00"), send)).toBe(0);
});

test("a failed alert is retried and never throws", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await notifyCallback("a", async () => { throw new Error("down"); });
  await requestedAt("2026-12-01T12:00");
  await escalateCallbacks(ist("2026-12-01T12:05"), send);
  expect(sent).toHaveLength(1);
  // A failed escalation is not counted as sent either.
  expect(await escalateCallbacks(ist("2026-12-01T12:31"), async () => false)).toBe(0);
  expect(await escalateCallbacks(ist("2026-12-01T12:36"), send)).toBe(1);
});

test("without a provider, email is reported as not sent", async () => {
  vi.stubEnv("NOTIFY_SENDER", "email");
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  await notifyCallback("a");
  expect(warn.mock.calls.join()).not.toContain("9000000001");
  expect(await q("select notified_at from callback_requests")).toEqual([{ notified_at: null }]);
});

test("the job route needs its key", async () => {
  expect((await call(escalate, { method: "POST" })).status).toBe(503);
  vi.stubEnv("JOB_KEY", "k");
  expect((await call(escalate, { method: "POST" })).status).toBe(401);
  expect((await call(escalate, { method: "POST", headers: { "x-job-key": "k" } })).json).toEqual({ escalated: 0 });
});
