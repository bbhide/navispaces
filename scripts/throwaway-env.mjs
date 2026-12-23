// The settings for a server started by a test: no real database, no real service, whatever the shell or an .env file has.
// Used by tests/e2e/serve.mjs and scripts/speed-check.mjs.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const SERVICES =
  /^(DATABASE_URL|TEST_DB|VITEST|MEDIA_DIR|SITE_LIVE|CSP_ENFORCE|DEMO_WALKTHROUGHS|AGENT_RERA_NUMBER|LEGAL_.*|REGISTERED_ADDRESS|GRIEVANCE_.*|COMMISSION_DISCLOSURE|RATES_CONFIRMED_ON|ALLOW_.*|SCREEN_OTP_NUMBERS|STAFF_DEV_EMAIL|SMS_.*|MSG91_.*|R2_.*|CF_.*|TURNSTILE_.*|NEXT_PUBLIC_.*|NOTIFY_SENDER|EMAIL_.*|WHATSAPP_.*|CRM_.*|TELECRM_.*|ALERT_WEBHOOK|INDEXNOW_KEY|JOB_KEY|RERA_.*)$/;
/** Always set, so that nothing can fill them in later. */
const ALWAYS = [
  "DATABASE_URL", "ALERT_WEBHOOK", "NOTIFY_SENDER", "INDEXNOW_KEY", "EMAIL_API_URL", "EMAIL_API_KEY", "WHATSAPP_SENDER", "WHATSAPP_API_URL",
  "WHATSAPP_API_TOKEN", "CF_ZONE_ID", "CF_PURGE_TOKEN", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL",
  "MSG91_AUTH_KEY", "MSG91_TEMPLATE_ID", "SMS_SENDER", "CRM_SENDER", "TELECRM_ENTERPRISE_ID", "TELECRM_TOKEN",
];

/** Every name given a value in a .env file here. */
function namesInFiles(dir) {
  return readdirSync(dir).filter((f) => /^\.env(\.|$)/.test(f))
    .flatMap((f) => [...readFileSync(path.join(dir, f), "utf8").matchAll(/^\s*(?:export\s+)?([\w.-]+)\s*[=:]/gm)].map((m) => m[1]));
}

/**
 * `base` with every such setting made empty, then `own` on top. Empty, not deleted: Next reads the .env files into any
 * name that is not defined, and leaves a defined one alone even when it is empty (@next/env, processEnv).
 */
export function throwawayEnv(own, { base = process.env, dir = process.cwd() } = {}) {
  const env = { ...base };
  for (const name of [...ALWAYS, ...Object.keys(base).filter((n) => SERVICES.test(n)), ...namesInFiles(dir).filter((n) => !(n in base))]) env[name] = "";
  delete env.NODE_ENV; // Next sets its own
  return { ...env, ...own };
}

/** Reads the settings as Next will, .env files included, and throws unless the database is the folder made for the test. */
export function assertThrowaway(env, dataDir, { dev = false, dir = process.cwd() } = {}) {
  const nextEnv = createRequire(import.meta.url).resolve("@next/env");
  const read = `require(process.argv[1]).loadEnvConfig(process.argv[2], process.argv[3] === "dev", { info() {}, error() {} });
    console.log(JSON.stringify([process.env.DATABASE_URL ?? "", process.env.DATA_DIR ?? ""]));`;
  const r = spawnSync(process.execPath, ["-e", read, nextEnv, dir, dev ? "dev" : "production"], { env, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`Could not check which database the test server would use. ${r.stderr}`);
  const [url, data] = JSON.parse(r.stdout);
  // The address is not printed: it holds a password.
  if (url || data !== dataDir) throw new Error("Stopped: this test server would not use its own throwaway database.");
}
