import type { DeskEvent } from "./types";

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

export function describe(e: DeskEvent): string {
  const m = e.meta ?? {};
  switch (e.type) {
    case "project_view": return `Opened ${e.project ?? "a project"}`;
    case "long_view": return `Spent over a minute on ${e.project ?? "a project"}`;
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
