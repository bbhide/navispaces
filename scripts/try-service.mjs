// Tries one outside service by hand, on the day its keys arrive. Sends exactly one test message or picture, to the
// target given here, through the same code and settings as the app, and prints the provider's own answer.
// It writes nothing to the database, so no buyer is touched.
//
//   node --env-file=/etc/navispaces.env --experimental-strip-types --no-warnings scripts/try-service.mjs <service> <target> --send
//
//   sms       <ten digit mobile>       one sign-in code. It signs nobody in
//   whatsapp  <ten digit mobile>       one alert, with invented words
//   telecrm   <ten digit mobile>       one lead marked as a test. It stays in TeleCRM until someone deletes it there
//   email     <address>                one message in the form sales receive
//   storage   <bucket name>            uploads a small picture, reads it at its public address, deletes it
//   purge     <path, such as /about>   clears that one page from Cloudflare's cache
//
// Without --send it only says what it would do. Exits with 1 unless the service said yes.
import { randomInt } from "node:crypto";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

// The senders are part of the app, whose files leave ".ts" off their imports as Next allows. Node does not.
registerHooks({
  resolve(specifier, context, next) {
    // lib/storage.ts throws this, and the file it lives in is for route handlers only.
    if (specifier === "./admin/http") return { url: "data:text/javascript,export class Refusal extends Error {}", shortCircuit: true };
    const from = specifier.startsWith("@/") ? new URL(`../${specifier.slice(2)}.ts`, import.meta.url)
      : specifier.startsWith(".") && context.parentURL?.endsWith(".ts") ? new URL(`${specifier}.ts`, context.parentURL) : null;
    if (from && existsSync(fileURLToPath(from))) return next(pathToFileURL(fileURLToPath(from)).href, context);
    if (/^next\/(cache|headers|server)$/.test(specifier)) return next(`${specifier}.js`, context);
    return next(specifier, context);
  },
});

const NEEDS = {
  sms: ["MSG91_AUTH_KEY", "MSG91_TEMPLATE_ID"],
  whatsapp: ["WHATSAPP_API_URL", "WHATSAPP_API_TOKEN", "WHATSAPP_ALERT_TEMPLATE"],
  telecrm: ["TELECRM_ENTERPRISE_ID", "TELECRM_TOKEN"],
  email: ["EMAIL_API_URL", "EMAIL_API_KEY", "EMAIL_FROM"],
  storage: ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL"],
  purge: ["CF_ZONE_ID", "CF_PURGE_TOKEN"],
};
const SECRET = /KEY|TOKEN|SECRET|PASSWORD|DATABASE_URL|WEBHOOK/;
const secrets = Object.entries(process.env).filter(([k, v]) => SECRET.test(k) && v && v.length >= 6).map(([, v]) => v).sort((a, b) => b.length - a.length);
const mask = (text) => secrets.reduce((t, s) => t.replaceAll(s, "[secret]"), String(text));
const say = (text) => console.log(mask(text));
function stop(text) {
  console.error(mask(text));
  process.exit(1);
}

const args = process.argv.slice(2);
const [service, target] = args.filter((a) => !a.startsWith("--"));
const unknown = args.find((a) => a.startsWith("--") && a !== "--send");
if (unknown) stop(`Unknown option ${unknown}.`);
if (!Object.hasOwn(NEEDS, service ?? "") || !target) stop(`Usage: try-service.mjs ${Object.keys(NEEDS).join("|")} <target> --send`);
const missing = NEEDS[service].filter((n) => !process.env[n]);
if (service === "storage" && !process.env.R2_ACCOUNT_ID && !process.env.R2_ENDPOINT) missing.unshift("R2_ACCOUNT_ID");
if (missing.length) stop(`Not set: ${missing.join(", ")}.`);

const { normalisePhone } = await import("../lib/session.ts");
const takesPhone = ["sms", "whatsapp", "telecrm"].includes(service);
const phone = takesPhone ? normalisePhone(target) : null;
if (takesPhone && !phone) stop("Give an Indian mobile number of ten digits.");
if (service === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) stop("Give one email address.");
if (service === "storage" && target !== process.env.R2_BUCKET) stop("That is not the bucket in R2_BUCKET.");
if (service === "purge" && !/^\/(?!\/)/.test(target)) stop("Give a path on the site, starting with /.");

if (!args.includes("--send")) stop(`Would send one real ${service} request, to ${target}. Nothing was sent. Add --send to do it.`);

// The app's code calls fetch, so this shows each request and the whole answer.
const real = globalThis.fetch;
let answer = null;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  say(`> ${init?.method ?? input.method ?? "GET"} ${url}`);
  const started = Date.now();
  const res = await real(input, init).catch((e) => {
    say(`< no answer: ${e.cause?.code ?? e.name}`);
    throw e;
  });
  const type = res.headers.get("content-type") ?? "";
  const body = type.startsWith("image/") ? "(a picture)" : await res.clone().text().catch(() => "(the answer was cut off)");
  say(`< HTTP ${res.status} in ${Date.now() - started} ms\n${body.slice(0, 4000)}`);
  answer = { status: res.status, body, headers: res.headers };
  return res;
};

const RUN = {
  async sms() {
    const { sendMsg91 } = await import("../lib/sms.ts");
    const code = String(randomInt(100000, 1000000));
    await sendMsg91(phone, code);
    say(`MSG91 took it. The phone should show ${code}. If nothing comes in a minute, look at the SMS logs in MSG91's panel.`);
    return true;
  },
  async whatsapp() {
    process.env.WHATSAPP_SENDER = "template";
    const { getSender } = await import("../lib/whatsapp.ts");
    const { SITE } = await import("../lib/site.ts");
    // A time-out also counts as sent in the app, so an answer is asked for here.
    return (await getSender()({ phone, project: "Test project", changes: "This is a test message", url: `${SITE.url}/` })) && answer?.status === 200;
  },
  async telecrm() {
    const { telecrm, fieldMap, toFields } = await import("../lib/telecrm.ts");
    const now = new Date();
    // Every fact, so that each field of the map can be checked. The words say it is a test.
    const lead = {
      facts: {
        phone, score: 1, reasons: "Test from the website. Not a buyer", topProject: "Test project", interest: "Low", projects: ["Test project"],
        lastSeen: now, verified: now, callback: true, callbackProject: "Test project", costSheet: true, consent: "Test. Not a buyer",
        doNotContact: true, link: "https://example.com/test", source: "NaviSpaces test",
      },
      note: "Test from the website. Nothing needs doing",
    };
    const send = telecrm();
    const fields = toFields(lead.facts, fieldMap());
    const taken = await send(lead);
    say("Fields sent:");
    for (const [name, value] of Object.entries(fields)) say(`  ${name}: ${JSON.stringify(value)}`);
    if (process.env.TELECRM_ACTION_CODE) say(`  and one timeline entry of type ${process.env.TELECRM_ACTION_CODE}`);
    say("A yes does NOT prove that the fields were kept: TeleCRM drops an unknown name or a wrong type and does not say so.\nOpen this lead in TeleCRM, check every line above, then delete it.");
    return "id" in taken;
  },
  async email() {
    const { sendEmail } = await import("../lib/notify.ts");
    return sendEmail({ to: target, subject: "Test from the website", text: "This is a test of the messages sales will receive. Nothing needs doing." });
  },
  async storage() {
    const { putImage, removeImage } = await import("../lib/storage.ts");
    // One white dot.
    const dot = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==", "base64");
    const url = await putImage(dot, "image/png");
    let ok = false;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      ok = res.ok && res.headers.get("content-type") === "image/png" && Buffer.from(await res.arrayBuffer()).equals(dot);
      say(`Type: ${res.headers.get("content-type")}. Cache: ${res.headers.get("cache-control")}.`);
      if (!ok) say("The picture could not be read at its public address. Check R2_PUBLIC_URL and the bucket's public access.");
    } finally {
      await removeImage(url);
    }
    return ok;
  },
  async purge() {
    const { purgePaths } = await import("../lib/purge.ts");
    await purgePaths([target]);
    return answer?.status === 200 && JSON.parse(answer.body).success === true;
  },
};

try {
  const ok = await RUN[service]();
  say(ok ? "Result: accepted." : "Result: NOT accepted.");
  process.exitCode = ok ? 0 : 1;
} catch (e) {
  say(`Result: NOT accepted. ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
}
