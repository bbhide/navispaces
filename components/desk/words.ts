import { indiaDay } from "@/lib/format";
import { readTime, TOOLS, toolsUsed } from "@/lib/interest";
import type { DeskEvent, DeskInterest } from "./types";

export function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} hr ago`;
  const days = Math.round(s / 86400);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}
export function when(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

/** "cost calculator, project map and price history" */
const list = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : (words[0] ?? ""));

const toolNames = (events: DeskEvent[]) => toolsUsed(events).map((t) => TOOLS[t.tool]);

/** The tools of one project, with how often where it is more than once. */
export const toolList = (i: DeskInterest) => i.tools.map((t) => TOOLS[t.tool] + (t.count > 1 ? ` (${t.count} times)` : "")).join(", ");

/** One line of the timeline. Tools used one after another on one project and day share a line. */
export function timelineLines(events: DeskEvent[]): { type: string; at: string; text: string }[] {
  const groups: DeskEvent[][] = [];
  const day = (e: DeskEvent) => indiaDay(new Date(e.at));
  for (const e of events) {
    const last = groups.at(-1);
    if (last && e.type === "tool" && last[0].type === "tool" && last[0].slug === e.slug && day(last[0]) === day(e)) last.push(e);
    else groups.push([e]);
  }
  return groups.map((g) => ({ type: g[0].type, at: g[0].at, text: g[0].type === "tool" ? usedTools(g) : describe(g[0]) }));
}
const usedTools = (g: DeskEvent[]) => `Used the ${list(toolNames(g))}${g[0].project ? ` on ${g[0].project}` : ""}`;

export function describe(e: DeskEvent): string {
  const m = e.meta ?? {};
  switch (e.type) {
    case "project_view": return `Opened ${e.project ?? "a project"}`;
    case "long_view": return `Spent over a minute on ${e.project ?? "a project"}`;
    case "dwell": return `Read ${e.project ?? "a project"} for ${readTime(Number(e.meta?.seconds) || 0)}`;
    case "tool": return usedTools([e]);
    case "investor_view": return `Checked rent and yield on ${e.project ?? "a project"}`;
    case "cost_sheet": return `Downloaded the cost sheet for ${e.project ?? "a project"}${m.bhk ? ` (${m.bhk} BHK${m.floor ? `, floor ${m.floor}` : ""})` : ""}`;
    case "callback": return `Asked for a ${m.channel === "whatsapp" ? "WhatsApp chat" : "call back"}${e.project ? ` about ${e.project}` : ""}`;
    case "compare": return "Compared projects";
    case "save": return `Saved ${e.project ?? "a project"}`;
    case "login": return "Verified their mobile number";
    case "search": {
      const bits = [m.bhk ? `${m.bhk} BHK` : "", m.budget ? `up to ₹${Number(m.budget) / 100000} L` : "", m.status && m.status !== "any" ? String(m.status).replace(/-/g, " ") : "", m.node && m.node !== "all" ? `in ${String(m.node)[0].toUpperCase()}${String(m.node).slice(1)}` : ""].filter(Boolean);
      return bits.length ? `Searched for ${bits.join(", ")}` : "Cleared their search filters";
    }
    default: return e.type;
  }
}

/** Calls the desk API and returns the body, or throws an Error whose message can be shown as it is. */
export async function deskFetch<T>(url: string, init?: { method: string; body: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      cache: "no-store",
      ...(init && { method: init.method, headers: { "content-type": "application/json" }, body: JSON.stringify(init.body) }),
    });
  } catch {
    // An expired Cloudflare sign-in also lands here: it answers with a redirect the browser will not follow.
    throw new Error("Lost the connection. If this message stays, reload the page to sign in again.");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? "The desk could not do that. Try again.");
  }
  return (res.headers.get("content-type")?.startsWith("application/json") ? res.json() : res.blob()) as Promise<T>;
}
