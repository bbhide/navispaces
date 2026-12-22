/**
 * Where faults go. Each one is a line of JSON on stderr, and a short post to ALERT_WEBHOOK when that is set.
 * Everything is scrubbed of personal data first. A paid service such as Sentry can be added in `deliver()`.
 */

export interface ReportContext {
  source: "server" | "browser";
  /** A path or a route pattern. Anything after "?" is dropped. */
  route?: string;
  method?: string;
  digest?: string;
}

const MAX_INPUT = 20_000;
/** What people put between the digits of a number, every kind of dash included. */
const SEPARATOR = String.raw`(?:[\s.,;()/+_~*|\-\u00ad\u00b7\u200b-\u200d\u2010-\u2015\u2022\u2043\u2212\u2060\ufe58\ufe63\uff0d]|%2[0-9a-f]){0,3}`;

/** Order matters: values named by a header or key go first, then anything that looks personal on its own. */
const RULES: [RegExp, string][] = [
  // To the next space, whatever is in it: a password can hold "/", "@" or a quote.
  [/(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/\S*/gi, "[connection]"],
  // The whole rest of the line, for the same reason.
  [/(password|passwd|pwd)(["']?\s{0,5}[:=])[^\n]*/gi, "$1$2 [removed]"],
  // The whole rest of the line: a cookie header holds several values.
  [/\b(set-cookie|cookie|proxy-authorization|authorization|x-job-key)\b(["']?\s{0,5}[:=])[^\n]*/gi, "$1$2 [removed]"],
  [/\b(bearer|basic)\s{1,5}[\w.~+/=-]{8,}/gi, "$1 [removed]"],
  [/\b(token|secret|otp|session|api[_-]?key)(["']?\s{0,5}[:=]\s{0,5})["']?[^\s"'&;,}]+/gi, "$1$2[removed]"],
  // user:password@ inside a connection address.
  [/\/\/[^/\s:@]{0,100}:[^/\s@]{1,200}@/g, "//[removed]@"],
  [/(\/[^\s?"'()]{0,500})\?[^\s"':()]+/g, "$1?[removed]"],
  [/\beyJ[\w-]{5,}\.[\w-]+\.[\w-]*/g, "[token]"],
  // The last part must be letters, so package paths such as next@16.5.3 are left alone.
  [/[\w.+-]{1,64}(?:@|%40)(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}\b/gi, "[email]"],
  // Ten or more digits, however they are spaced: a phone number, with or without +91. Better too much than too little.
  [new RegExp(String.raw`(?:(?:\+|%2B)${SEPARATOR})?\d(?:${SEPARATOR}\d){9,}`, "gi"), "[number]"],
  [/\b[0-9a-f]{32,}\b/gi, "[token]"],
];

export function scrub(text: string): string {
  return RULES.reduce((out, [pattern, to]) => out.replace(pattern, to), text.slice(0, MAX_INPUT));
}

/** Next's digest is a short number of its own, which the phone rule would otherwise remove. */
function cleanDigest(digest: string): string {
  return /^\d{1,12}(@E\d{1,6})?$/.test(digest) ? digest : scrub(digest).slice(0, 80);
}

/** The same answer as /api/health. Read through getBuiltinModule so no bundler has to follow it. */
function release(): string {
  if (process.env.RELEASE_COMMIT) return process.env.RELEASE_COMMIT;
  try {
    const fs = process.getBuiltinModule("node:fs");
    return fs.readFileSync(`${process.cwd()}/RELEASE`, "utf8").trim() || "unknown";
  } catch {
    return "unknown";
  }
}

/** Takes name, message and stack only. Other fields of an error can hold the data that caused it. */
export function describe(error: unknown, context: ReportContext) {
  const e = (typeof error === "object" && error !== null ? error : { message: String(error) }) as Partial<Error> & { digest?: unknown };
  const digest = context.digest ?? (typeof e.digest === "string" ? e.digest : undefined);
  return {
    level: "error" as const,
    time: new Date().toISOString(),
    release: release(),
    source: context.source,
    method: context.method,
    route: context.route === undefined ? undefined : scrub(context.route.split(/[?#]/)[0]).slice(0, 300),
    name: scrub(String(e.name || "Error")).slice(0, 100),
    message: scrub(String(e.message ?? "")).slice(0, 1000),
    stack: e.stack ? scrub(String(e.stack)).slice(0, 4000) : undefined,
    digest: digest ? cleanDigest(digest) : undefined,
  };
}

/** Anyone can send a browser report, so those have a small share of their own and cannot use up the server's. */
export const ALERTS = { repeatMinutes: 10, perHour: { server: 20, browser: 3 } };

/** Held in this process only. A restart forgets, which at worst repeats one post. */
const posted = new Map<string, number>();
let recent: Record<ReportContext["source"], number[]> = { server: [], browser: [] };
/** Browser errors since the last post about them. */
let unposted = 0;

function shouldPost(source: ReportContext["source"], key: string, now: number): boolean {
  recent[source] = recent[source].filter((t) => now - t < 3_600_000);
  for (const [k, t] of posted) if (now - t >= ALERTS.repeatMinutes * 60_000) posted.delete(k);
  if (posted.has(key) || recent[source].length >= ALERTS.perHour[source]) return false;
  posted.set(key, now);
  recent[source].push(now);
  return true;
}

export function resetAlerts(): void {
  posted.clear();
  recent = { server: [], browser: [] };
  unposted = 0;
}

type Line = ReturnType<typeof describe>;

/** The path only when it could be one of ours. It comes from outside, and must not carry a sentence or a link. */
const plainPath = (route = "") => (/^\/[\w\-/[\]]{0,120}$/.test(route) && !route.includes("//") ? route : "an unusual address");

/** Nothing the sender wrote goes in for a browser. The log has the detail. */
function summary(line: Line): string {
  const head = `NaviSpaces ${line.source} error (${line.release.slice(0, 7)})`;
  if (line.source === "browser") return `${head}: ${line.name} at ${plainPath(line.route)}. ${unposted} since the last alert. The log has the details.`;
  return `${head} at ${line.route ?? "?"}: ${line.name}: ${line.message.slice(0, 200)}${line.digest ? ` [${line.digest}]` : ""}`;
}

async function deliver(line: Line): Promise<void> {
  console.error(JSON.stringify(line));
  const url = process.env.ALERT_WEBHOOK;
  // Numbers are left out of the key, so "row 1 failed" and "row 2 failed" are one fault.
  const key = [line.source, line.name, line.source === "browser" ? plainPath(line.route) : line.message.replace(/\d+/g, "#")].join("|");
  if (line.source === "browser") unposted++;
  if (!url || !shouldPost(line.source, key, Date.now())) return;
  const text = summary(line);
  if (line.source === "browser") unposted = 0;
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) console.error(`ALERT_WEBHOOK answered ${res.status}`);
}

/** Never throws: reporting a fault must not cause another. */
export async function reportError(error: unknown, context: ReportContext): Promise<void> {
  try {
    await deliver(describe(error, context));
  } catch (e) {
    // The webhook address is a secret, so only the kind of failure is written.
    console.error(`Could not report an error: ${e instanceof Error ? e.name : "unknown"}`);
  }
}
