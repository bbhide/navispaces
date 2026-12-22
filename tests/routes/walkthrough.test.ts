import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { afterEach, expect, test, vi } from "vitest";

/** The walkthrough made from a real developer's plans is shown only by a build made with DEMO_WALKTHROUGHS=1. */

async function load(flag: string) {
  vi.resetModules();
  vi.stubEnv("DEMO_WALKTHROUGHS", flag);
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

test("without the switch the walkthrough pages and their files are not there", async () => {
  const { overview, furnished, filesClosed } = await load("");
  expect(overview.generateStaticParams()).toEqual([]);
  expect(furnished.generateStaticParams()).toEqual([]);
  await expect(overview.default(at({ slug }))).rejects.toMatchObject({ digest: expect.stringContaining("404") });
  await expect(furnished.default(at({ slug, tour }))).rejects.toMatchObject({ digest: expect.stringContaining("404") });
  expect(filesClosed).toBe(true);
});

test("with it they are", async () => {
  const { overview, furnished, filesClosed } = await load("1");
  expect(overview.generateStaticParams()).toEqual([{ slug }]);
  const [first] = furnished.generateStaticParams();
  await expect(furnished.default(at(first))).resolves.toBeTruthy();
  expect(filesClosed).toBe(false);
});
