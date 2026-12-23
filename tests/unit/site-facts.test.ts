import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { SEARCH_CRAWLERS } from "@/lib/seo";

afterEach(() => vi.unstubAllEnvs());

const names = (text: string) => [...text.matchAll(/[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+/g)].map((m) => m[0]).sort();
const between = (file: string, start: string, end: string) => {
  const text = readFileSync(file, "utf8");
  const from = text.indexOf(start) + start.length;
  return text.slice(from, text.indexOf(end, from));
};
const switches = ["SITE_URL", "SITE_LIVE", "DEMO_WALKTHROUGHS"];

test("every fact lib/site.ts reads is passed on by the build and by the deploy script, and is documented", () => {
  const read = [...readFileSync("lib/site.ts", "utf8").matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1]);
  const facts = [...new Set(read)].filter((n) => !switches.includes(n)).sort();
  expect(facts.length).toBeGreaterThan(5);
  expect(names(between("next.config.ts", "const BUILD_FACTS = [", "]"))).toEqual(facts);
  expect(names(between("deploy/update.sh", '\nFACTS="', '"'))).toEqual(facts);
  const guide = readFileSync("DEPLOYMENT.md", "utf8");
  for (const name of facts) expect(guide, name).toContain(`| \`${name}\` |`);
});

test("the date of the accountant's sign-off must be a real date", async () => {
  const load = async (v: string) => {
    vi.stubEnv("RATES_CONFIRMED_ON", v);
    vi.resetModules();
    return (await import("@/lib/site")).RATES_CONFIRMED_ON;
  };
  expect(await load("")).toBeNull();
  expect(await load("2027-01-20")).toBe("2027-01-20");
  for (const wrong of ["20 January 2027", "2027-02-30", "2027-13-01"]) await expect(load(wrong)).rejects.toThrow(/YYYY-MM-DD/);
});

test("the policy is report-only until the build has CSP_ENFORCE=1", async () => {
  const { default: config } = await import("@/next.config");
  const keys = async () => (await config("phase-production-build").headers!())[0].headers.map((h) => h.key);
  vi.stubEnv("CSP_ENFORCE", "");
  expect(await keys()).toContain("Content-Security-Policy-Report-Only");
  vi.stubEnv("CSP_ENFORCE", "1");
  expect(await keys()).toContain("Content-Security-Policy");
  expect(await keys()).not.toContain("Content-Security-Policy-Report-Only");
});

test("the release check asks as each assistant the live robots.txt lets in", () => {
  const agents = between("scripts/check-release.sh", 'ASSISTANTS="', '"').split(" ");
  const engines = ["Googlebot", "Bingbot", "DuckDuckBot", "Applebot"];
  expect(agents).toEqual(SEARCH_CRAWLERS.filter((a) => !engines.includes(a)));
});

test("an open site is not built without the facts the law wants, and a closed one is", async () => {
  const { default: config } = await import("@/next.config");
  const required = names(between("next.config.ts", "const REQUIRED_WHEN_LIVE = [", "]"));
  expect(required).toEqual(["AGENT_RERA_NUMBER", "GRIEVANCE_EMAIL", "GRIEVANCE_OFFICER", "LEGAL_ENTITY_NAME"]);
  expect(names(between("deploy/update.sh", '\nREQUIRED_WHEN_LIVE="', '"'))).toEqual(required);
  for (const name of required) vi.stubEnv(name, "");
  vi.stubEnv("SITE_LIVE", "");
  expect(() => config("phase-production-build")).not.toThrow();
  vi.stubEnv("SITE_LIVE", "1");
  vi.stubEnv("GRIEVANCE_OFFICER", " ");
  vi.stubEnv("LEGAL_ENTITY_NAME", "Test Company (not real)");
  expect(() => config("phase-production-build")).toThrow(/not set: AGENT_RERA_NUMBER, GRIEVANCE_OFFICER, GRIEVANCE_EMAIL$/);
  expect(() => config("phase-development-server")).not.toThrow();
  for (const name of required) vi.stubEnv(name, "dummy");
  expect(() => config("phase-production-build")).not.toThrow();
});
