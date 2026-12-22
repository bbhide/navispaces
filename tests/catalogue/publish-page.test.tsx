import { Suspense } from "react";
import { prerender } from "react-dom/static";
import { beforeEach, expect, test, vi } from "vitest";
import ProjectPage from "@/app/projects/[slug]/page";
import { AuthProvider } from "@/components/Auth";
import { CompareProvider } from "@/components/Compare";
import { adminProject, getProject, invalidateCatalogue } from "@/lib/catalog";
import { q } from "@/lib/db";
import { developerPages } from "@/lib/developers";
import { freshDb } from "../helpers";

vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push() {} }), usePathname: () => "/" }));

const SLUGS = ["filed-a", "filed-b", "filed-c"];
beforeEach(async () => {
  await freshDb();
  for (const [i, slug] of SLUGS.entries()) {
    const [{ id }] = await q<{ id: number }>(
      "insert into projects (slug, node, tier, published, lat, lon, position_checked) values ($1, 'ulwe', 'register', true, 18.97, 73.02, true) returning id", [slug]);
    await q("insert into project_register (project_id, name, status, read_on) values ($1, $2, 'under-construction', current_date)", [id, `Filed ${i}`]);
    const [phase] = await q<{ id: number }>("insert into phases (project_id, rera_no) values ($1, $2) returning id", [id, `TEST-${i}`]);
    await q("insert into phase_register (phase_id, promoter, qr_url) values ($1, 'Filing Company LLP', 'https://example.test/1')", [phase.id]);
  }
  invalidateCatalogue();
});

async function html(slug: string): Promise<string> {
  const node = await ProjectPage({ params: Promise.resolve({ slug }) });
  const { prelude } = await prerender(<Suspense><AuthProvider><CompareProvider>{node}</CompareProvider></AuthProvider></Suspense>);
  return (await new Response(prelude as ReadableStream).text()).replaceAll("<!-- -->", "");
}

test("a Register project with no prices and no brand is public, and its filing company is called the promoter", async () => {
  expect((await adminProject("filed-a"))!.reasons).toEqual([]);
  const page = await html("filed-a");
  expect(page).toContain("Promoter (as registered with MahaRERA): Filing Company LLP");
  expect(page).not.toMatch(/by Filing Company LLP in|By Filing Company|By , |by  in|Price per sq ft over time|undefined|NaN/);
  expect((await getProject("filed-a"))!.developer).toBe("");
  // Three projects of one company would be enough for a developer page, if it were a brand.
  expect(await developerPages()).toEqual([]);
});

test("without a promoter either, it is not", async () => {
  await q("update phase_register set promoter = null");
  invalidateCatalogue();
  expect((await adminProject("filed-a"))!.reasons.map((r) => r.code)).toEqual(["developer"]);
  expect(await getProject("filed-a")).toBeUndefined();
});

test("registered sales are shown with their source and the day the register was read, or not at all", async () => {
  const [{ id }] = await q<{ id: number }>("select id from projects where slug = 'filed-a'");
  await q("insert into registered_prices (project_id, quarter, rate, sales) values ($1, '2026-07-01', 9000, 12)", [id]);
  invalidateCatalogue();
  // Whether or not the publishing check is told of the prices, the page never shows one without its source.
  if (await getProject("filed-a")) expect(await html("filed-a")).not.toContain("Price per sq ft over time");
  await q("update project_register set price_source = 'Registered agreements' where project_id = $1", [id]);
  invalidateCatalogue();
  expect(await html("filed-a")).toMatch(/12 registered agreements\. Source: Registered agreements, read \d/);
});
