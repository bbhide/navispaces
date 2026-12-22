import { q, tx } from "./db";
import { indiaDay } from "./format";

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
};

export interface ScoredEvent {
  type: string;
  slug: string | null;
  at: string;
}

export function scoreLead(events: ScoredEvent[]) {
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
  await tx(async (run) => {
    // The lock makes two events arriving together score one after the other, so the later one counts both.
    const [lead] = await run<{ id: string }>("select id from leads where id = $1 for update", [leadId]);
    if (!lead) return;
    const events = await run<{ type: string; slug: string | null; created_at: Date }>(
      `select e.type, e.slug, e.created_at from events e join visitors v on v.id = e.visitor_id
       where v.lead_id = $1 order by e.created_at`,
      [leadId],
    );
    const { score, reasons } = scoreLead(events.map((e) => ({ type: e.type, slug: e.slug, at: e.created_at.toISOString() })));
    await run(
      `update leads set score = $2, score_reasons = $3, scored_at = now(), last_seen_at = coalesce($4::timestamptz, created_at)
       where id = $1`,
      [leadId, score, JSON.stringify(reasons), events.at(-1)?.created_at.toISOString() ?? null],
    );
  });
}

/** Scores leads that have never been scored, or whose score was cleared after a change of weights. */
export async function scorePending(limit = 500): Promise<void> {
  const rows = await q<{ id: string }>("select id from leads where scored_at is null limit $1", [limit]);
  for (const r of rows) await rescoreLead(r.id);
}
