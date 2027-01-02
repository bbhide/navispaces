// Starts one server for the browser tests, on its own throwaway data. Playwright runs it (playwright.config.ts).
//
//   node --experimental-strip-types tests/e2e/serve.mjs plain 3240   the production build, as it is before launch
//   node --experimental-strip-types tests/e2e/serve.mjs live 3241    the production build with SITE_LIVE=1
//   node --experimental-strip-types tests/e2e/serve.mjs dev 3242     next dev, where the sign-in code is on screen
//   node --experimental-strip-types tests/e2e/serve.mjs turnstile 3243   production with Cloudflare's test keys and the
//                                                        Content-Security-Policy enforced. Needs the internet
//
// Data goes in .data/e2e-<kind> and is made again each time. Builds go in .next/e2e-<kind>.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { migrate } from "../../lib/migrate.ts";
import { hashToken } from "../../lib/password.ts";
import { loadPlaces } from "../../scripts/load-reference-data.mjs";
import { loadSample } from "../../scripts/load-sample-data.mjs";
import { assertThrowaway, throwawayEnv } from "../../scripts/throwaway-env.mjs";

const [kind, port] = process.argv.slice(2);
if (!["plain", "live", "dev", "turnstile"].includes(kind) || !/^\d+$/.test(port ?? "")) {
  console.error("Usage: serve.mjs <plain|live|dev|turnstile> <port>");
  process.exit(1);
}
const dataDir = path.join(process.cwd(), ".data", `e2e-${kind}`);
const read = (name) => JSON.parse(readFileSync(new URL(`../../data/${name}.json`, import.meta.url), "utf8"));

async function prepare() {
  rmSync(dataDir, { recursive: true, force: true });
  mkdirSync(dataDir, { recursive: true });
  const db = new PGlite(path.join(dataDir, "pg"));
  await migrate(db);
  const projects = read("projects");
  // Enough in one area for a second page of its list.
  const base = projects.find((p) => p.slug === "gadhi-riverside-panvel");
  const extra = kind === "dev" ? [] : Array.from({ length: 24 }, (_, i) => ({
    ...base, slug: `test-court-${i + 1}-panvel`, name: `Test Court ${i + 1}`, reraNo: `SAMPLE-T${i + 1}`,
    lat: base.lat + (i % 5) * 0.003, lon: base.lon + Math.floor(i / 5) * 0.003,
  }));
  await db.transaction(async (t) => {
    const q = async (text, params) => (await t.query(text, params)).rows;
    await loadPlaces(q, read("places"));
    await loadSample(q, { projects: [...projects, ...extra], connectivity: read("connectivity"), trend: read("locality-trend") });
  });
  await db.query("insert into slug_aliases (slug, project_id) select 'old-address-kharghar', id from projects where slug = 'hillcrest-kharghar'");
  await db.query("insert into staff (email, name, role) values ('asha@example.com', 'Asha Test', 'admin')");
  // The link the release spec opens. The token is "e2e-link".
  await db.query("insert into staff_password_links (staff_id, token, expires_at) select id, $1, now() + interval '1 hour' from staff", [hashToken("e2e-link")]);
  await db.close();
}

// Nothing from the shell or an .env file may point a test at a real database or service, or change what is being tested.
const env = throwawayEnv({
  DATA_DIR: dataDir,
  SITE_URL: `http://localhost:${port}`,
  NEXT_DIST_DIR: `.next/e2e-${kind}`,
  NEXT_TSCONFIG: `.data/e2e-${kind}/tsconfig.json`,
  NEXT_TELEMETRY_DISABLED: "1",
  ALLOW_EMBEDDED_DB: "1",
});
// A live build needs the facts the law wants. These are plainly nobody's.
if (kind === "live") Object.assign(env, {
  SITE_LIVE: "1", AGENT_RERA_NUMBER: "TEST-NOT-A-REAL-NUMBER", LEGAL_ENTITY_NAME: "Test Company (not real)",
  GRIEVANCE_OFFICER: "Test Officer (not real)", GRIEVANCE_EMAIL: "grievance@example.com",
});
// Published by Cloudflare for testing: developers.cloudflare.com/turnstile/troubleshooting/testing.
if (kind === "turnstile") Object.assign(env, {
  CSP_ENFORCE: "1", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET: "1x0000000000000000000000000000000AA",
  ALLOW_SCREEN_OTP: "1", SCREEN_OTP_NUMBERS: "9000077701,9000077702",
});
if (kind === "dev") {
  env.STAFF_DEV_EMAIL = "asha@example.com";
  env.DEMO_WALKTHROUGHS = "1"; // so the accessibility check can open them
  env.RERA_EXTRACT_DIR = path.join(process.cwd(), "integrations", "rera-inspector", "fixture");
} else env.OTP_KEY = randomBytes(32).toString("hex");
assertThrowaway(env, dataDir, { dev: kind === "dev" });

const next = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
let child;
const run = (...args) => new Promise((resolve) => {
  child = spawn(process.execPath, [next, ...args], { env, stdio: "inherit" });
  child.on("exit", (code) => resolve(code ?? 1));
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => (child ? child.kill(signal) : process.exit(1)));

await prepare();
// Next edits its TypeScript settings to name the build folder. Give it a copy, and put back the file it writes.
writeFileSync(path.join(dataDir, "tsconfig.json"), JSON.stringify({ extends: "../../tsconfig.json", include: ["../../next-env.d.ts", "../../app/**/*", "../../components/**/*", "../../lib/**/*"] }));
// Another of these servers may have written it already, so its folder name comes out.
const types = existsSync("next-env.d.ts") ? readFileSync("next-env.d.ts", "utf8").replace(/\.next\/e2e-\w+\//g, ".next/") : null;
let code = kind === "dev" ? 0 : await run("build");
if (code === 0) code = await run(kind === "dev" ? "dev" : "start", "-H", "localhost", "-p", port);
if (types === null) rmSync("next-env.d.ts", { force: true });
else writeFileSync("next-env.d.ts", types);
process.exit(code);
