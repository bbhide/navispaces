import { Suspense } from "react";
import { prerender } from "react-dom/static";
import { beforeAll, expect, test, vi } from "vitest";
import ComparePage from "@/app/compare/page";
import { GET as costSheet } from "@/app/api/cost-sheet/[slug]/route";
import NodePage, { generateMetadata as nodeMetadata } from "@/app/navi-mumbai/[node]/page";
import FilterPage from "@/app/navi-mumbai/[node]/[filter]/page";
import NodePageN from "@/app/navi-mumbai/[node]/page/[n]/page";
import Home from "@/app/page";
import ProjectPage, { generateMetadata } from "@/app/projects/[slug]/page";
import sitemap from "@/app/sitemap";
import { AuthProvider } from "@/components/Auth";
import { CompareProvider } from "@/components/Compare";
import projectsJson from "@/data/projects.json";
import { allProjects, invalidateCatalogue } from "@/lib/catalog";
import { q } from "@/lib/db";
import { PAGE_SIZE } from "@/lib/filters";
import { createSession, setSessionCookie } from "@/lib/session";
import { call } from "../helpers";

// Pages are awaited first, as Next does before it sends anything, so notFound() and redirects reach the test.
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push() {} }), usePathname: () => "/" }));

async function html(page: Promise<React.ReactNode> | React.ReactNode): Promise<string> {
  const node = await page;
  const { prelude } = await prerender(<Suspense><AuthProvider><CompareProvider>{node}</CompareProvider></AuthProvider></Suspense>);
  return (await new Response(prelude as ReadableStream).text()).replaceAll("<!-- -->", "");
}
const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
const digest = (p: Promise<unknown>) => p.then(() => "rendered", (e: { digest?: string }) => e.digest ?? String(e));
const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";

beforeAll(async () => {
  await allProjects(); // loads the sample
  const [{ id }] = await q<{ id: number }>(
    `insert into projects (slug, node, tier, published, lat, lon, position_checked)
     values ('filed-only', 'ulwe', 'register', true, 18.97, 73.02, true) returning id`,
  );
  await q("insert into project_register (project_id, name, developer, status, price_source, read_on) values ($1, 'Filed Only', 'Filed Builder', 'under-construction', 'MahaRERA', current_date)", [id]);
  const [phase] = await q<{ id: number }>("insert into phases (project_id, rera_no) values ($1, 'TEST-1') returning id", [id]);
  await q("insert into phase_register (phase_id, qr_url) values ($1, 'https://example.test/1')", [phase.id]);
  await q("insert into slug_aliases (slug, project_id) values ('old-name', $1)", [id]);
  invalidateCatalogue();
});

test("every sample project renders with its price, cost and number", async () => {
  for (const p of projectsJson) {
    const page = await html(ProjectPage(params({ slug: p.slug })));
    for (const part of [p.name, p.reraNo, "What you will actually pay", "Price per sq ft over time", "Major connectivity", "Request a call back"]) expect(page).toContain(part);
  }
});

test("a Register project renders without costs or a contact button, whatever is missing", async () => {
  const page = await html(ProjectPage(params({ slug: "filed-only" })));
  expect(page).toContain("We hold no asking price");
  expect(page).toContain("TEST-1");
  expect(page).not.toMatch(/What you will actually pay|Request a call back|NaN|undefined|Infinity|₹0/);
  const meta = await generateMetadata(params({ slug: "filed-only" }));
  expect(meta.description).not.toMatch(/NaN|undefined|null/);
});

test("an unknown address is a 404 and an old one a permanent redirect", async () => {
  expect(await digest(ProjectPage(params({ slug: "nope" })))).toBe(NOT_FOUND);
  expect(await digest(ProjectPage(params({ slug: "old-name" })))).toMatch(/^NEXT_REDIRECT;.*;\/projects\/filed-only;308;$/);
  expect(await digest(NodePage(params({ node: "nope" })))).toBe(NOT_FOUND);
  expect(await digest(FilterPage(params({ node: "ulwe", filter: "constructor" })))).toBe(NOT_FOUND);
  expect(await digest(NodePageN(params({ node: "ulwe", n: "2" })))).toBe(NOT_FOUND);
  expect(await digest(Home({ searchParams: Promise.resolve({ page: "9" }) }))).toBe(NOT_FOUND);
});

test("node, filter and compare pages render", async () => {
  expect(await html(NodePage(params({ node: "ulwe" })))).toContain("Filed Only");
  expect(await html(FilterPage(params({ node: "panvel", filter: "2-bhk" })))).toContain("2 BHK flats in");
  const [a, b] = projectsJson;
  const compare = await html(ComparePage({ searchParams: Promise.resolve({ p: `${a.slug},${b.slug},filed-only` }) }));
  expect(compare).toContain("All-in cost for that flat");
  expect(compare).not.toContain("Filed Only"); // no costs to compare
});

test("a long list is cut into pages joined by plain links, and the home page does not carry every card", async () => {
  await q(
    `insert into projects (slug, node, tier, published, lat, lon, position_checked)
     select 'extra-' || n, 'ulwe', 'register', true, 18.97, 73.02, true from generate_series(1, 40) n`,
  );
  await q(`insert into project_register (project_id, name, developer, status, price_source, read_on)
           select id, 'Extra ' || id, 'B', 'ready', 'MahaRERA', current_date from projects where slug like 'extra-%'`);
  await q("insert into phases (project_id, rera_no, qr_url) select id, 'X' || id, 'https://example.test/' || id from projects where slug like 'extra-%'");
  invalidateCatalogue();
  const total = (await allProjects()).length;
  expect(total).toBe(projectsJson.length + 41);
  const home = await html(Home({ searchParams: Promise.resolve({}) }));
  expect(home.match(/<article/g)).toHaveLength(PAGE_SIZE);
  expect(home).toContain(`${total} projects`);
  expect(home).toContain('href="/?page=2"');
  const second = await html(NodePageN(params({ node: "ulwe", n: "2" })));
  expect(second).toContain('href="/navi-mumbai/ulwe"');
  expect((await nodeMetadata(params({ node: "ulwe" }))).alternates?.canonical).toBe("/navi-mumbai/ulwe");
  expect((await sitemap()).filter((e) => e.url.includes("/projects/"))).toHaveLength(total);
});

test("a project with no floors on record gets a cost sheet without a floor", async () => {
  const [p] = projectsJson;
  await q("insert into leads (id, phone) values ('l1', '9000000001')");
  await call(async () => { await setSessionCookie(await createSession(q, "l1")); return new Response(null, { status: 204 }); });
  const sheet = async () => (await call(costSheet, { url: `/api/cost-sheet/${p.slug}?floor=9`, params: { slug: p.slug } })).text;
  expect(await sheet()).toContain("Floor rise");
  const found = (await allProjects()).find((x) => x.slug === p.slug)!;
  const floors = found.floors;
  found.floors = 0;
  expect(await sheet()).not.toMatch(/[Ff]loor (rise|0|9)|NaN|null/);
  expect(await html(ProjectPage(params({ slug: p.slug })))).not.toMatch(/Floor \d+ of|of 0/);
  found.floors = floors;
});

test("with no station near, the compare and project pages say so", async () => {
  await q("delete from places where kind = 'station'");
  invalidateCatalogue();
  const [a, b] = projectsJson;
  const compare = await html(ComparePage({ searchParams: Promise.resolve({ p: `${a.slug},${b.slug}` }) }));
  expect(compare).toContain("No station within range");
  expect(compare).not.toMatch(/Infinity|NaN|undefined/);
  expect(await html(ProjectPage(params({ slug: a.slug })))).toContain("No station within range");
});
