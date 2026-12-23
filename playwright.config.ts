import { defineConfig, devices } from "@playwright/test";

// `npm run test:e2e`. Each server gets its own data and build folder: see tests/e2e/serve.mjs.
const PORTS: Record<string, number> = { plain: 3240, live: 3241, dev: 3242, ...(process.env.E2E_TURNSTILE ? { turnstile: 3243 } : {}) };
const url = (kind: string) => `http://localhost:${PORTS[kind]}`;

const chromium = {
  ...devices["Desktop Chrome"],
  viewport: { width: 1440, height: 900 },
  // The usual one says "Headless", and the site does not count visits from robots.
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  // The maps need WebGL, which a machine without a graphics card has to do in software.
  launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
};
/** `npm run test:e2e:all` runs the release and buyer specs in these as well. */
const OTHERS = {
  firefox: { ...devices["Desktop Firefox"], viewport: { width: 1440, height: 900 } },
  safari: { ...devices["Desktop Safari"], viewport: { width: 1440, height: 900 } },
  iphone: { ...devices["iPhone 15"] },
};

export default defineConfig({
  testDir: "tests/e2e",
  // The tests in a file follow one buyer or one member of staff, and share one database.
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: { trace: "retain-on-failure" },
  projects: [
    { name: "release", testMatch: "release.spec.ts", use: { ...chromium, baseURL: url("plain") }, metadata: { live: url("live") } },
    { name: "buyer", testMatch: "buyer.spec.ts", use: { ...chromium, baseURL: url("dev") } },
    { name: "signin", testMatch: "signin.spec.ts", use: { ...chromium, baseURL: url("dev") } },
    // The desk shows the buyer who asked for a call back in the buyer spec.
    { name: "staff", testMatch: "staff.spec.ts", dependencies: ["buyer"], use: { ...chromium, baseURL: url("dev") } },
    // Public pages on the production build; what needs a sign-in, drafts or staff pages on the dev server.
    { name: "a11y", testMatch: "a11y.spec.ts", use: { ...chromium, baseURL: url("plain") }, metadata: { dev: url("dev") } },
    // `E2E_TURNSTILE=1 npm run test:e2e -- --project=turnstile`. Off otherwise, because it needs the internet.
    ...(process.env.E2E_TURNSTILE ? [{ name: "turnstile", testMatch: "turnstile.spec.ts", use: { ...chromium, baseURL: url("turnstile") } }] : []),
    // Behind a switch, so that the everyday run stays quick and needs only Chromium.
    ...(process.env.E2E_ALL ? Object.entries(OTHERS).flatMap(([name, use]) => [
      { name: `release-${name}`, testMatch: "release.spec.ts", use: { ...use, baseURL: url("plain") }, metadata: { live: url("live") } },
      { name: `buyer-${name}`, testMatch: "buyer.spec.ts", use: { ...use, baseURL: url("dev") } },
    ]) : []),
  ],
  webServer: Object.keys(PORTS).map((kind) => ({
    command: `node --experimental-strip-types --no-warnings tests/e2e/serve.mjs ${kind} ${PORTS[kind]}`,
    url: `${url(kind)}/api/health`,
    timeout: 600_000,
    reuseExistingServer: false, // a second run would meet the first one's data
    gracefulShutdown: { signal: "SIGTERM" as const, timeout: 10_000 },
  })),
});
