// Many buyers at once: ask for a code, enter it, look at three projects, save one. Reports speed and errors.
//
//   node scripts/load-test.mjs [http://localhost:3000] [--buyers 100] [--at-once 20] [--from 0] [--one-address]
//
// The server must show codes on the page, so no SMS is sent: SMS_SENDER=screen, and on a production build
// ALLOW_SCREEN_OTP=1 and SCREEN_OTP_NUMBERS holding the invented numbers, which --list-numbers prints. Buyers use
// 9000000000 and up; --from starts further along, since a number may only ask for so many codes an hour. It leaves invented leads behind, so it talks only to this machine unless --allow-remote is given:
// point it at a test database. Raise SMS_DAILY_CAP on the server to go past the daily ceiling of 500 codes.
//
// Each buyer claims an address of their own in X-Forwarded-For, which works only without a proxy in front.
// --one-address leaves that out, to see the limit per connection at work.
import { parseArgs } from "node:util";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    buyers: { type: "string", default: "100" }, "at-once": { type: "string", default: "20" },
    from: { type: "string", default: "0" }, "list-numbers": { type: "boolean" }, "one-address": { type: "boolean" }, "allow-remote": { type: "boolean" },
  },
});
const base = new URL(positionals[0] ?? "http://localhost:3000").origin;
const buyers = Number(opt.buyers), atOnce = Number(opt["at-once"]);
const start = Number(opt.from);
if (!(buyers > 0 && atOnce > 0 && start >= 0 && start + buyers <= 1_000_000)) {
  console.error("--buyers and --at-once must be numbers above 0, and --from plus --buyers at most 1000000.");
  process.exit(1);
}
const phoneOf = (n) => `9000${String(n).padStart(6, "0")}`;
if (opt["list-numbers"]) {
  console.log(Array.from({ length: buyers }, (_, i) => phoneOf(start + i)).join(","));
  process.exit(0);
}
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname) && !opt["allow-remote"]) {
  console.error("This writes invented leads. Give --allow-remote to run it against another machine.");
  process.exit(1);
}

const times = new Map(); // step -> milliseconds of each answer
const errors = new Map(); // "step: 429 message" -> how many

const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
const slugs = [...sitemap.matchAll(/\/projects\/([a-z0-9-]+)</g)].map((m) => m[1]);
if (!slugs.length) {
  console.error("The site lists no projects.");
  process.exit(1);
}

/** One request as a browser would send it. Gives the reply's JSON, or null when it failed. */
async function send(who, step, path, body) {
  const began = performance.now();
  let failed;
  try {
    const res = await fetch(base + path, {
      method: "POST",
      headers: {
        "content-type": "application/json", origin: base, "user-agent": "Mozilla/5.0 (NaviSpaces load test)",
        cookie: [...who.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        ...(!opt["one-address"] && { "x-forwarded-for": who.address }),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    for (const c of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(c);
      who.cookies.set(name, value);
    }
    const json = await res.json().catch(() => ({}));
    if (res.ok) return json;
    failed = `${res.status} ${json.error ?? ""}`;
  } catch (e) {
    failed = e.cause?.code ?? e.name;
  } finally {
    if (!times.has(step)) times.set(step, []);
    times.get(step).push(performance.now() - began);
    if (failed) errors.set(`${step}: ${failed}`, (errors.get(`${step}: ${failed}`) ?? 0) + 1);
  }
  return null;
}

let finished = 0;
async function buyer(i) {
  const n = start + i;
  const who = { cookies: new Map(), address: `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}` };
  const phone = phoneOf(n);
  const asked = await send(who, "ask for a code", "/api/otp/request", { phone });
  if (!asked) return;
  if (!asked.demoCode) throw new Error("The server did not show the code. Set SMS_SENDER=screen on it.");
  if (!(await send(who, "enter the code", "/api/otp/verify", { phone, code: asked.demoCode }))) return;
  let ok = true;
  for (let k = 0; k < 3; k++) ok = Boolean(await send(who, "look at a project", "/api/events", { type: "project_view", slug: slugs[(n * 7 + k) % slugs.length] })) && ok;
  if ((await send(who, "save a project", "/api/saved", { slug: slugs[(n * 7) % slugs.length] })) && ok) finished++;
}

const began = performance.now();
let next = 0;
await Promise.all(Array.from({ length: Math.min(atOnce, buyers) }, async () => {
  while (next < buyers) await buyer(next++);
}));
const seconds = (performance.now() - began) / 1000;

const all = [...times.values()].flat();
const failed = [...errors.values()].reduce((a, b) => a + b, 0);
console.log(`${finished} of ${buyers} buyers got to the end, ${atOnce} at once, in ${seconds.toFixed(1)}s.`);
console.log(`${all.length} requests, ${(all.length / seconds).toFixed(0)} a second, ${failed} failed.\n`);
const row = (name, list) => {
  list.sort((a, b) => a - b);
  const at = (p) => `${Math.round(list[Math.min(list.length - 1, Math.floor(list.length * p))])}`.padStart(7);
  console.log(`${name.padEnd(20)}${String(list.length).padStart(7)}${at(0.5)}${at(0.95)}${at(0.99)}${at(1)}`);
};
console.log(`${"milliseconds".padEnd(20)}  count    p50    p95    p99    max`);
for (const [step, list] of times) row(step, list);
row("all", all);
if (errors.size) console.log("\nErrors");
for (const [what, n] of [...errors].sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(6)}  ${what}`);
