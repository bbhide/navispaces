import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { afterEach, expect, test, vi } from "vitest";

/**
 * The walkthrough made from a real developer's plans is there on a demo build, and on a live build only when it is
 * made with DEMO_WALKTHROUGHS=1.
 */

async function load(flag: string, live = "") {
  vi.resetModules();
  vi.stubEnv("DEMO_WALKTHROUGHS", flag);
  vi.stubEnv("SITE_LIVE", live);
  // A live build refuses to start without these.
  if (live) for (const name of ["AGENT_RERA_NUMBER", "LEGAL_ENTITY_NAME", "GRIEVANCE_OFFICER", "GRIEVANCE_EMAIL"]) vi.stubEnv(name, name === "GRIEVANCE_EMAIL" ? "grievance@example.com" : "Test value");
  const overview = await import("@/app/walkthrough/[slug]/page");
  const furnished = await import("@/app/walkthrough/[slug]/[tour]/page");
  const config = (await import("@/next.config")).default(PHASE_PRODUCTION_BUILD);
  const rewrites = (await config.rewrites!()) as { beforeFiles: { source: string }[] };
  return { overview, furnished, filesClosed: rewrites.beforeFiles.some((r) => r.source === "/tours/:path*") };
}
afterEach(() => vi.unstubAllEnvs());

const at = <T extends object>(params: T) => ({ params: Promise.resolve(params) });
const slug = "kalpataru-park-riviera";
const tour = "grande-a";

async function closed(flag: string, live: string) {
  const { overview, furnished, filesClosed } = await load(flag, live);
  expect(overview.generateStaticParams()).toEqual([]);
  expect(furnished.generateStaticParams()).toEqual([]);
  await expect(overview.default(at({ slug }))).rejects.toMatchObject({ digest: expect.stringContaining("404") });
  await expect(furnished.default(at({ slug, tour }))).rejects.toMatchObject({ digest: expect.stringContaining("404") });
  expect(filesClosed).toBe(true);
}

async function open(flag: string, live: string) {
  const { overview, furnished, filesClosed } = await load(flag, live);
  expect(overview.generateStaticParams()).toEqual([{ slug }]);
  const [first] = furnished.generateStaticParams();
  await expect(furnished.default(at(first))).resolves.toBeTruthy();
  expect(filesClosed).toBe(false);
}

test("a demo build has the walkthrough pages and their files", () => open("", ""));
test("a demo build can leave them out", () => closed("0", ""));
test("a live build leaves them out", () => closed("", "1"));
test("a live build has them only when it asks", () => open("1", "1"));
