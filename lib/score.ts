import { projectName } from "./catalog";
import { queueCrm } from "./crm-queue";
import { q, tx } from "./db";
import { indiaDay } from "./format";
import { interestByProject, readingSeconds, readTime, toolsUsed, type Activity } from "./interest";

/**
 * Lead score. Starting weights, to be tuned against real bookings.
 * Each rule also returns its reason, so sales can see why a lead is ranked where it is.
 */
export const WEIGHTS = {
  callback: 40,
  cost_sheet: 20,
  investor_view: 15,
  compare: 10,
  save: 10,
  return_visit: 10,
  long_view: 5, // per project viewed for over a minute
  reading: 1, // per 2 minutes of reading, on all projects together
  tool: 2, // per different tool used
};
/** Both stay well below a call back or a cost sheet, however much is read or tried. */
export const MOST_POINTS = { reading: 10, tools: 10 };
const READING_STEP_SECONDS = 120;

export type ScoredEvent = Activity;

/** `names` gives each project's name by its slug, for the reasons. */
export function scoreLead(events: ScoredEvent[], names: Map<string, string> = new Map()) {
  const reasons: { label: string; points: number }[] = [];
  const has = (t: string) => events.some((e) => e.type === t);
  if (has("callback")) reasons.push({ label: "Asked to be contacted", points: WEIGHTS.callback });
  if (has("cost_sheet")) reasons.push({ label: "Downloaded a cost sheet", points: WEIGHTS.cost_sheet });
  if (has("investor_view")) reasons.push({ label: "Used the investor maths", points: WEIGHTS.investor_view });
  if (has("compare")) reasons.push({ label: "Compared projects", points: WEIGHTS.compare });
  if (has("save")) reasons.push({ label: "Saved a project", points: WEIGHTS.save });
  const days = new Set(events.map((e) => indiaDay(new Date(e.at))));
  if (days.size > 1) reasons.push({ label: `Came back on ${days.size} days`, points: WEIGHTS.return_visit });
  const long = new Set(events.filter((e) => e.type === "long_view" && e.slug).map((e) => e.slug));
  if (long.size)
    reasons.push({
      label: `Spent over a minute on ${long.size} project${long.size > 1 ? "s" : ""}`,
      points: WEIGHTS.long_view * long.size,
    });
  const seconds = readingSeconds(events);
  const readPoints = Math.min(MOST_POINTS.reading, Math.floor(seconds / READING_STEP_SECONDS) * WEIGHTS.reading);
  if (readPoints) {
    const read = interestByProject(events).filter((i) => i.seconds > 0).sort((a, b) => b.seconds - a.seconds);
    const most = names.get(read[0].slug) ?? "a project";
    reasons.push({
      label: read.length > 1 ? `Read ${read.length} projects for ${readTime(seconds)}, mostly ${most}` : `Read ${most} for ${readTime(seconds)}`,
      points: readPoints,
    });
  }
  const tools = toolsUsed(events).length;
  if (tools) reasons.push({ label: `Used ${tools} ${tools === 1 ? "tool" : "tools"}`, points: Math.min(MOST_POINTS.tools, tools * WEIGHTS.tool) });
  return { score: reasons.reduce((s, r) => s + r.points, 0), reasons };
}

/** Telecom rules allow contact on the strength of an enquiry for seven days. */
export const CONTACT_WINDOW_DAYS = 7;

export function contactWindow(lastEnquiryAt: string | null, now = Date.now()) {
  if (!lastEnquiryAt) return { open: false, daysLeft: 0 };
  const left = CONTACT_WINDOW_DAYS - (now - new Date(lastEnquiryAt).getTime()) / 864e5;
  return { open: left > 0, daysLeft: Math.max(0, Math.ceil(left)) };
}

export interface ContactFacts {
  consent_contact: boolean;
  last_enquiry_at: Date | string | null;
}

/** Why sales may not call or message this lead, or null when they may. The API enforces it; the page only shows it. */
export function contactRefusal(lead: ContactFacts, now = Date.now()): { reason: "no_consent" | "window_closed"; text: string } | null {
  if (!lead.consent_contact)
    return { reason: "no_consent", text: "Do not contact. They did not agree to calls or WhatsApp." };
  const last = lead.last_enquiry_at ? new Date(lead.last_enquiry_at).toISOString() : null;
  if (!contactWindow(last, now).open)
    return { reason: "window_closed", text: "Wait for a new enquiry. The seven-day window after their last one has closed." };
  return null;
}

/** Works out one lead's score from its events and stores it. Call it after recording an event. */
export async function rescoreLead(leadId: string): Promise<void> {
  // Before the transaction: the catalogue reads on a connection of its own, which an embedded database does not have.
  const read = await q<{ slug: string }>(
    `select distinct e.slug from events e join visitors v on v.id = e.visitor_id
     where v.lead_id = $1 and e.type = 'dwell' and e.slug is not null`,
    [leadId],
  );
  const names = new Map<string, string>();
  for (const { slug } of read) names.set(slug, (await projectName(slug)) ?? "a project");
  await tx(async (run) => {
    // The lock makes two events arriving together score one after the other, so the later one counts both.
    const [lead] = await run<{ score: number; top_interest: string | null }>("select score, top_interest from leads where id = $1 for update", [leadId]);
    if (!lead) return;
    const events = await run<{ type: string; slug: string | null; meta: Record<string, unknown> | null; created_at: Date }>(
      `select e.type, e.slug, e.meta, e.created_at from events e join visitors v on v.id = e.visitor_id
       where v.lead_id = $1 order by e.created_at`,
      [leadId],
    );
    const activity = events.map((e) => ({ type: e.type, slug: e.slug, meta: e.meta, at: e.created_at.toISOString() }));
    const { score, reasons } = scoreLead(activity, names);
    const [most] = interestByProject(activity);
    const top = most ? `${most.slug} ${most.level}` : null;
    await run(
      `update leads set score = $2, score_reasons = $3, scored_at = now(), last_seen_at = coalesce($4::timestamptz, created_at),
         top_interest = $5
       where id = $1`,
      [leadId, score, JSON.stringify(reasons), events.at(-1)?.created_at.toISOString() ?? null, top],
    );
    if (score !== lead.score || top !== lead.top_interest) await queueCrm(run, leadId, "score");
  });
}

/** Scores leads that have never been scored, or whose score was cleared after a change of weights. */
export async function scorePending(limit = 500): Promise<void> {
  const rows = await q<{ id: string }>("select id from leads where scored_at is null limit $1", [limit]);
  for (const r of rows) await rescoreLead(r.id);
}
