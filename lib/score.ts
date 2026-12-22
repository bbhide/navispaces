/**
 * Lead score. Starting weights, to be tuned against real bookings.
 * Each rule also returns its reason, so sales can see why a lead is ranked where it is.
 */
export const WEIGHTS = {
  callback: 40,
  cost_sheet: 20,
  investor_view: 15,
  compare: 10,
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
  const days = new Set(events.map((e) => e.at.slice(0, 10)));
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
