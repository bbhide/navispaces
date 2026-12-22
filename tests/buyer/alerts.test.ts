import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { POST as job } from "@/app/api/saved/alerts-job/route";
import { quietHours, queueAlerts, runAlerts, sendAlerts } from "@/lib/alerts";
import { allProjects, invalidateCatalogue } from "@/lib/catalog";
import { q, tx } from "@/lib/db";
import { saveProject } from "@/lib/saved";
import { changeConsent } from "@/lib/session";
import type { AlertMessage } from "@/lib/whatsapp";
import { call, freshDb } from "../helpers";

let projects: { id: number; slug: string; name: string }[];
let sent: AlertMessage[];
const send = async (m: AlertMessage) => (sent.push(m), true);

/** A time of day in India, today or `days` from now. */
function at(time: string, days = 0): Date {
  const india = new Date(Date.now() + 330 * 60_000 + days * 864e5).toISOString().slice(0, 10);
  return new Date(`${india}T${time}:00+05:30`);
}
const noon = () => at("12:00");

async function buyer(id: string, alerts: boolean, ...saves: number[]) {
  await q("insert into leads (id, phone) values ($1, $2)", [id, `90000000${id.padStart(2, "0")}`]);
  if (alerts) await tx((t) => changeConsent(t, id, { alerts: true }));
  for (const i of saves) await saveProject(id, projects[i].slug);
}
const change = (i: number, field: string, old: string, next: string) =>
  q("insert into catalogue_changes (project_id, field, old, new, source) values ($1, $2, $3, $4, 'import')", [projects[i].id, field, old, next]);
const rows = () => q<{ lead_id: string; status: string; reason: string | null }>("select lead_id, status, reason from alerts order by id");

beforeEach(async () => {
  await freshDb();
  invalidateCatalogue();
  projects = await allProjects();
  sent = [];
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("alerts", () => {
  test("a price change queues one alert for a consenting saver only", async () => {
    await buyer("1", true, 0);
    await buyer("2", false, 0);
    await buyer("3", true, 1);
    await change(0, "ratePerSqft", "7000", "7200");
    await change(0, "ratePerSqft", "7200", "7500");
    await change(0, "amenities", "a", "b");
    expect(await queueAlerts()).toBe(1);
    expect(await rows()).toEqual([{ lead_id: "1", status: "pending", reason: null }]);
    expect(await sendAlerts(noon(), send)).toMatchObject({ sent: 1 });
    expect(sent[0]).toMatchObject({
      phone: "9000000001",
      project: projects[0].name,
      changes: "Rate: ₹7,000 per sq ft to ₹7,500 per sq ft",
      url: expect.stringContaining(`/projects/${projects[0].slug}`),
    });
  });

  test("a second run queues nothing new", async () => {
    await buyer("1", true, 0);
    await change(0, "possession", "2027-06", "2027-12");
    expect((await runAlerts(noon(), send)).queued).toBe(1);
    expect(await runAlerts(noon(), send)).toEqual({ queued: 0, sent: 0, skipped: 0, held: 0 });
    expect(sent).toHaveLength(1);
  });

  test("a second change the same day waits for tomorrow", async () => {
    await buyer("1", true, 0);
    await change(0, "possession", "2027-06", "2027-12");
    await runAlerts(noon(), send);
    await change(0, "possession", "2027-12", "2028-03");
    expect(await runAlerts(noon(), send)).toMatchObject({ queued: 1, sent: 0, held: 1 });
    expect(await sendAlerts(at("10:00", 1), send)).toMatchObject({ sent: 1 });
  });

  test("turning alerts off skips what is waiting, even if turned on again", async () => {
    await buyer("1", true, 0);
    await buyer("2", true, 0);
    await change(0, "possession", "2027-06", "2027-12");
    await queueAlerts();
    await tx((t) => changeConsent(t, "1", { alerts: false }));
    await tx((t) => changeConsent(t, "2", { alerts: false }));
    await tx((t) => changeConsent(t, "2", { alerts: true }));
    expect(await sendAlerts(noon(), send)).toMatchObject({ sent: 0, skipped: 2 });
    expect((await rows()).map((r) => r.reason)).toEqual(["alerts turned off", "alerts turned off"]);
  });

  test("alerts turned off while a run is under way are not sent", async () => {
    await buyer("1", true, 0);
    await buyer("2", true, 0);
    await change(0, "possession", "2027-06", "2027-12");
    await queueAlerts();
    // Whoever is first, the other one switches off during that send.
    const during: typeof send = async (m) => {
      await tx((t) => changeConsent(t, m.phone === "9000000001" ? "2" : "1", { alerts: false }));
      return send!(m);
    };
    expect(await sendAlerts(noon(), during)).toMatchObject({ sent: 1, held: 1 });
    expect(await sendAlerts(noon(), send)).toMatchObject({ sent: 0, skipped: 1 });
    expect(sent).toHaveLength(1);
  });

  test("two a day for each buyer, and a ceiling for everyone", async () => {
    await buyer("1", true, 0, 1, 2);
    await buyer("2", true, 0);
    for (const i of [0, 1, 2]) await change(i, "priceMin", "5000000", "5500000");
    vi.stubEnv("ALERTS_DAILY_CEILING", "2");
    expect(await runAlerts(noon(), send)).toMatchObject({ queued: 4, sent: 2, held: 2 });
    vi.stubEnv("ALERTS_DAILY_CEILING", "100");
    // Buyer 1 has had two, so only buyer 2's goes.
    expect(await sendAlerts(noon(), send)).toMatchObject({ sent: 1, held: 1 });
    expect(sent.filter((m) => m.phone === "9000000001")).toHaveLength(2);
    expect(await sendAlerts(at("10:00", 1), send)).toMatchObject({ sent: 1 });
  });

  test("nothing goes between 21:00 and 09:00 in India", async () => {
    expect(["20:59", "21:00", "02:00", "08:59", "09:00"].map((t) => quietHours(at(t)))).toEqual([false, true, true, true, false]);
    await buyer("1", true, 0);
    await change(0, "possession", "2027-06", "2027-12");
    expect(await runAlerts(at("22:00"), send)).toMatchObject({ queued: 1, held: 1 });
    expect(sent).toEqual([]);
    expect(await sendAlerts(at("09:00", 1), send)).toMatchObject({ sent: 1 });
  });

  test("a removed save and a change that was undone are skipped", async () => {
    await buyer("1", true, 0, 1);
    await change(0, "possession", "2027-06", "2027-12");
    await change(1, "possession", "2027-06", "2027-12");
    await change(1, "possession", "2027-12", "2027-06");
    await queueAlerts();
    await q("delete from saved_projects where project_id = $1", [projects[0].id]);
    await sendAlerts(noon(), send);
    expect((await rows()).map((r) => r.reason).sort()).toEqual(["changed back", "no longer saved"]);
  });

  test("a failed send is tried again, then given up; no sender keeps it waiting", async () => {
    await buyer("1", true, 0);
    await change(0, "possession", "2027-06", "2027-12");
    expect(await runAlerts(noon(), null)).toMatchObject({ held: 1 });
    const fail = async () => false;
    for (let i = 0; i < 2; i++) expect(await sendAlerts(noon(), fail)).toMatchObject({ held: 1 });
    expect(await sendAlerts(noon(), fail)).toMatchObject({ skipped: 1 });
    expect((await rows())[0]).toMatchObject({ status: "skipped", reason: "send failed" });
  });

  test("the job route needs the key", async () => {
    vi.stubEnv("JOB_KEY", "test-key");
    expect((await call(job, { method: "POST" })).status).toBe(401);
    const res = await call(job, { method: "POST", headers: { "x-job-key": "test-key" } });
    expect(res.json).toMatchObject({ queued: 0 });
  });
});
