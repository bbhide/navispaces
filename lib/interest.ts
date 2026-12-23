import { indiaDay } from "./format";

/** The tools on a project page whose use is recorded, and how the sales desk names them. Safe in the browser. */
export const TOOLS = {
  calculator: "cost calculator",
  building: "building explorer",
  map: "project map",
  price_history: "price history",
  pictures: "pictures",
  nearby: "nearby places",
  rera: "MahaRERA record",
  walkthrough: "walkthrough",
} as const;
export type Tool = keyof typeof TOOLS;
export const isTool = (v: unknown): v is Tool => typeof v === "string" && Object.hasOwn(TOOLS, v);

/** The most reading time one browser can add to one project in one India day, so a scripted tab cannot inflate it. */
export const READING_CAP_SECONDS = 30 * 60;

/**
 * How interested a buyer is in one project. The first level with any one of its signs met is the answer, else Low.
 * Starting values, to be tuned against real bookings.
 *  High: asked for a call back or a cost sheet on it, or read it for 5 minutes and used 2 tools, or came on 3 days.
 *  Medium: saved it, or read it for 2 minutes, or used 2 tools, or came on 2 days.
 */
export const INTEREST = {
  highSeconds: 5 * 60,
  highTools: 2,
  highDays: 3,
  mediumSeconds: 2 * 60,
  mediumTools: 2,
  mediumDays: 2,
};
export type Level = "High" | "Medium" | "Low";
const RANK: Record<Level, number> = { High: 0, Medium: 1, Low: 2 };

export interface Activity {
  type: string;
  slug: string | null;
  at: string;
  meta?: Record<string, unknown> | null;
}

export interface Interest {
  slug: string;
  level: Level;
  visits: number;
  days: number;
  /** Time spent reading the page, with the tab in front and the buyer active. */
  seconds: number;
  tools: { tool: Tool; count: number }[];
  saved: boolean;
  costSheet: boolean;
  callback: boolean;
  lastSeen: string;
}

const secondsOf = (e: Activity) => (e.type === "dwell" ? Number(e.meta?.seconds) || 0 : 0);

export function readingSeconds(events: Activity[]): number {
  return events.reduce((n, e) => n + secondsOf(e), 0);
}

export function toolsUsed(events: Activity[]): Interest["tools"] {
  const counts = new Map<Tool, number>();
  for (const e of events) {
    const tool = e.type === "tool" ? e.meta?.tool : null;
    if (isTool(tool)) counts.set(tool, (counts.get(tool) ?? 0) + 1);
  }
  return [...counts].map(([tool, count]) => ({ tool, count })).sort((a, b) => b.count - a.count);
}

function levelOf(i: Omit<Interest, "level">): Level {
  if (
    i.callback || i.costSheet || i.days >= INTEREST.highDays ||
    (i.seconds >= INTEREST.highSeconds && i.tools.length >= INTEREST.highTools)
  ) return "High";
  if (i.saved || i.seconds >= INTEREST.mediumSeconds || i.tools.length >= INTEREST.mediumTools || i.days >= INTEREST.mediumDays) return "Medium";
  return "Low";
}

/** Every project one buyer touched, the most interesting to them first. */
export function interestByProject(events: Activity[]): Interest[] {
  const bySlug = new Map<string, Activity[]>();
  for (const e of events) {
    if (!e.slug) continue;
    const list = bySlug.get(e.slug);
    if (list) list.push(e);
    else bySlug.set(e.slug, [e]);
  }
  return [...bySlug]
    .map(([slug, own]): Interest => {
      const has = (type: string) => own.some((e) => e.type === type);
      const facts = {
        slug,
        visits: own.filter((e) => e.type === "project_view").length,
        days: new Set(own.map((e) => indiaDay(new Date(e.at)))).size,
        seconds: readingSeconds(own),
        tools: toolsUsed(own),
        saved: has("save"),
        costSheet: has("cost_sheet"),
        callback: has("callback"),
        lastSeen: own.reduce((last, e) => (e.at > last ? e.at : last), own[0].at),
      };
      return { ...facts, level: levelOf(facts) };
    })
    .sort(
      (a, b) =>
        RANK[a.level] - RANK[b.level] || Number(b.callback) - Number(a.callback) || Number(b.costSheet) - Number(a.costSheet) ||
        b.seconds - a.seconds || b.tools.length - a.tools.length || b.visits - a.visits || b.lastSeen.localeCompare(a.lastSeen),
    );
}

/** "under a minute", "1 minute", "7 minutes". */
export function readTime(seconds: number): string {
  if (seconds < 60) return "under a minute";
  const n = Math.round(seconds / 60);
  return `${n} ${n === 1 ? "minute" : "minutes"}`;
}
