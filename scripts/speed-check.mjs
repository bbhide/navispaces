// The mobile speed budget, the same locally and in CI:
//
//   node --experimental-strip-types scripts/speed-check.mjs
//
// Loads the sample catalogue into .data/perf, builds into .next-perf, starts the site on port 3250 and runs
// Lighthouse against the pages in lighthouserc.cjs. Reports are left in .lighthouseci/. Exit code 1 is a miss.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { migrate } from "../lib/migrate.ts";
import { loadSample } from "./load-sample-data.mjs";
import { assertThrowaway, throwawayEnv } from "./throwaway-env.mjs";

const PORT = "3250";
const URL_ = `http://localhost:${PORT}`;
const dataDir = path.join(process.cwd(), ".data", "perf");
const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));

async function prepare() {
  rmSync(dataDir, { recursive: true, force: true });
  mkdirSync(dataDir, { recursive: true });
  const db = new PGlite(path.join(dataDir, "pg"));
  await migrate(db);
  await db.transaction((t) => loadSample(async (text, params) => (await t.query(text, params)).rows, {
    projects: read("projects"), places: read("places"), connectivity: read("connectivity"), trend: read("locality-trend"),
  }));
  await db.close();
  // Next edits its TypeScript settings to name the build folder, so it gets a copy of its own.
  writeFileSync(path.join(dataDir, "tsconfig.json"), JSON.stringify({ extends: "../../tsconfig.json", include: ["../../next-env.d.ts", "../../app/**/*", "../../components/**/*", "../../lib/**/*"] }));
}

const env = throwawayEnv({
  DATA_DIR: dataDir,
  SITE_URL: URL_,
  NEXT_DIST_DIR: ".next-perf",
  NEXT_TSCONFIG: ".data/perf/tsconfig.json",
  NEXT_TELEMETRY_DISABLED: "1",
  OTP_KEY: randomBytes(32).toString("hex"),
  ALLOW_EMBEDDED_DB: "1",
});
assertThrowaway(env, dataDir);
// Use the browser Playwright installed, if it is there. Otherwise Lighthouse looks for Chrome.
if (!env.CHROME_PATH && existsSync(chromium.executablePath())) env.CHROME_PATH = chromium.executablePath();

const next = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
const running = new Set();
function start(command, args) {
  const child = spawn(command, args, { env, stdio: "inherit" });
  running.add(child);
  child.done = new Promise((resolve) => child.on("exit", (code) => {
    running.delete(child);
    resolve(code ?? 1);
  }));
  return child;
}
const stop = () => running.forEach((c) => c.kill("SIGTERM"));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { stop(); process.exit(1); });

async function ready(server) {
  for (let i = 0; i < 120 && server.exitCode === null; i++) {
    if (await fetch(URL_).then((r) => r.ok, () => false)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

const taken = await fetch(URL_).then(() => true, () => false);
if (taken) {
  console.error(`Something is already listening on port ${PORT}. Stop it first.`);
  process.exit(1);
}
await prepare();
const nextEnv = existsSync("next-env.d.ts") ? readFileSync("next-env.d.ts", "utf8") : null;
let code = 1;
try {
  code = await start(process.execPath, [next, "build"]).done;
  if (code === 0) {
    const server = start(process.execPath, [next, "start", "-H", "localhost", "-p", PORT]);
    if (await ready(server)) code = await start("npx", ["--yes", "@lhci/cli@0.15.1", "autorun", "--config=lighthouserc.cjs"]).done;
    else {
      console.error(`The site did not answer at ${URL_} within a minute${server.exitCode === null ? "" : ` (the server stopped with code ${server.exitCode})`}. Nothing was measured.`);
      code = 1;
    }
  }
} finally {
  stop();
  if (nextEnv === null) rmSync("next-env.d.ts", { force: true });
  else writeFileSync("next-env.d.ts", nextEnv);
}
process.exit(code);
