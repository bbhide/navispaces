import { Suspense } from "react";
import { prerender } from "react-dom/static";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import ComparePair from "@/app/compare/[pair]/page";
import { comparisons } from "@/app/compare/[pair]/pairs";
import DataPage from "@/app/data/page";
import DeveloperPage from "@/app/developers/[name]/page";
import { GET as keyFile } from "@/app/indexnow-key.txt/route";
import { GET as llms } from "@/app/llms.txt/route";
import FilterPage, { generateMetadata as filterMetadata } from "@/app/navi-mumbai/[node]/[filter]/page";
import NodePage, { generateMetadata as nodeMetadata } from "@/app/navi-mumbai/[node]/page";
import { generateMetadata as pageNMetadata } from "@/app/navi-mumbai/[node]/page/[n]/page";
import RatesPage from "@/app/navi-mumbai/[node]/property-rates/page";
import StationPage from "@/app/navi-mumbai/near/[station]/page";
import HubPage from "@/app/navi-mumbai/page";
import ProjectPage, { generateMetadata } from "@/app/projects/[slug]/page";
import shareImage from "@/app/projects/[slug]/opengraph-image";
import robots from "@/app/robots";
import { GET as sitemapIndex } from "@/app/sitemap-index.xml/route";
import { GET as sitemapFile } from "@/app/sitemaps/[file]/route";
import { FILE_LIMIT, sitemapFiles } from "@/app/sitemaps/entries";
import CalculatorPage from "@/app/tools/stamp-duty-calculator-maharashtra/page";
import { AuthProvider } from "@/components/Auth";
import { CompareProvider } from "@/components/Compare";
import { listingFor } from "@/components/NodeListing";
import { allProjects, invalidateCatalogue } from "@/lib/catalog";
import { q } from "@/lib/db";
import { developerPages } from "@/lib/developers";
import { indexNow } from "@/lib/indexnow";
import { pageIndex } from "@/lib/page-index";
import { jsonLd, launchRobots, listingMeta, siteData, TRAINING_CRAWLERS } from "@/lib/seo";
import { SITE } from "@/lib/site";
import { stationPages } from "@/lib/stations";
import { blocks, problems } from "./structured";

vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push() {} }), usePathname: () => "/" }));

async function html(page: Promise<React.ReactNode> | React.ReactNode): Promise<string> {
  const node = await page;
  const { prelude } = await prerender(<Suspense><AuthProvider><CompareProvider>{node}</CompareProvider></AuthProvider></Suspense>);
  return (await new Response(prelude as ReadableStream).text()).replaceAll("<!-- -->", "");
}
const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
const file = async (name: string) => sitemapFile(new Request("http://x/"), params({ file: name }));
const locs = (xml: string) => [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].replace(SITE.url, ""));

beforeAll(async () => {
  await allProjects(); // loads the sample
  // One Register project that is public, and one of each kind that is not.
  await q(`insert into projects (slug, node, tier, published, lat, lon, position_checked) values
    ('filed-only', 'ulwe', 'register', true, 18.97, 73.02, true),
    ('switched-off', 'ulwe', 'register', false, 18.97, 73.02, true),
    ('held-back', 'ulwe', 'held', true, 18.97, 73.02, true),
    ('unchecked-pin', 'ulwe', 'register', true, 18.97, 73.02, false)`);
  await q(`insert into project_register (project_id, name, developer, status, possession, units, price_source, record_url, read_on)
    select id, 'Filed ' || slug, 'Filed Builder', 'under-construction', '2029-03-31', 120, 'MahaRERA', 'https://example.test/record', current_date
    from projects where slug in ('filed-only', 'switched-off', 'held-back', 'unchecked-pin')`);
  await q(`insert into phases (project_id, rera_no, qr_url) select id, 'TEST-' || slug, 'https://example.test/' || slug
    from projects where slug in ('filed-only', 'switched-off', 'held-back', 'unchecked-pin')`);
  invalidateCatalogue();
});

afterEach(() => {
  SITE.live = false;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("the switch is off unless the build sets it", () => {
  expect(SITE.live).toBe(false);
});

test("before launch robots.txt closes the whole site", () => {
  expect(robots()).toEqual({ rules: [{ userAgent: "*", disallow: "/" }] });
});

test("at launch robots.txt opens the site to search and assistants, and not to training", () => {
  SITE.live = true;
  const { rules, sitemap } = robots();
  const list = rules as { userAgent: string | string[]; allow?: string; disallow: string | string[] }[];
  const group = (name: string) => list.find((r) => [r.userAgent].flat().includes(name))!;
  for (const name of ["*", "Googlebot", "Bingbot", "OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "Claude-SearchBot", "Applebot"]) {
    expect(group(name).allow).toBe("/");
    expect(group(name).disallow).toEqual(expect.arrayContaining(["/desk", "/admin", "/api/", "/compare?", "/*?q=", "/*&bhk="]));
    // Lists are read through ?page=, and the chosen pairs are pages of their own.
    expect(group(name).disallow).not.toContain("/*?page=");
    expect(group(name).disallow).not.toContain("/compare");
  }
  for (const name of TRAINING_CRAWLERS) expect(group(name)).toMatchObject({ disallow: "/" });
  expect(sitemap).toBe(`${SITE.url}/sitemap-index.xml`);
  expect((launchRobots(true).rules as typeof list).at(-1)).toMatchObject({ allow: "/" });
});

test("the sitemaps are off before launch", async () => {
  expect((await sitemapIndex()).status).toBe(404);
  expect((await file("projects.xml")).status).toBe(404);
});

test("the sitemaps hold every public project and no other, with true dates", async () => {
  SITE.live = true;
  const xml = await (await file("projects.xml")).text();
  const listed = await allProjects();
  expect(locs(xml).sort()).toEqual(listed.map((p) => `/projects/${p.slug}`).sort());
  expect(xml).toContain("/projects/filed-only<");
  expect(xml).not.toMatch(/switched-off|held-back|unchecked-pin/);
  expect(xml).toContain(`<lastmod>${listed[0].updatedAt}</lastmod>`);

  const index = locs(await (await sitemapIndex()).text());
  expect(index).toEqual(expect.arrayContaining(["/sitemaps/projects.xml", "/sitemaps/areas.xml", "/sitemaps/rates.xml", "/sitemaps/static.xml"]));
  expect(locs(await (await file("static.xml")).text())).toContain("/compare");
  // Every file named in the index is there and has something in it.
  for (const path of index) expect(locs(await (await file(path.replace("/sitemaps/", ""))).text()).length).toBeGreaterThan(0);
  for (const name of ["projects-1.xml", "projects-2.xml", "nothing.xml", "constructor.xml", "projects"]) expect((await file(name)).status).toBe(404);
});

test("project titles and descriptions follow the format", async () => {
  const full = (await allProjects()).find((p) => p.tier === "full" && p.status !== "ready" && p.possession)!;
  const meta = await generateMetadata(params({ slug: full.slug }));
  expect(meta.title).toMatch(new RegExp(`^${full.name}, ${full.nodeName}: Price, Possession [A-Z][a-z]{2} \\d{4}$`));
  expect(meta.description).toMatch(new RegExp(`^${full.name} by ${full.developer}: [\\d, and]+ BHK from ₹[\\d.]+ (L|Cr)\\. Full cost breakdown, price history and MahaRERA details\\.$`));
  const register = await generateMetadata(params({ slug: "filed-only" }));
  expect(register.title).toBe("Filed filed-only, Ulwe: MahaRERA Record, Possession Mar 2029");
  expect(register.description).not.toMatch(/₹|cost|price/i);
});

test("filter titles count the projects and price the flats the page is about", async () => {
  const meta = await filterMetadata(params({ node: "panvel", filter: "2-bhk" }));
  expect(meta.title).toMatch(/^2 BHK Flats in Panvel: \d+ Projects from ₹[\d.]+ (Lakh|Crore)$/);
  expect(meta.description).toMatch(/^\d+ registered projects with 2 BHK flats in Panvel, Navi Mumbai, ₹.+ to ₹.+\. Prices checked (since )?\d+ \w{3} \d{4}\. Compare cost, carpet area and possession\.$/);
  const listing = (await listingFor("panvel", "2-bhk"))!;
  const slugs = listing.shown.map((c) => c.slug);
  const cheapest = Math.min(...(await allProjects()).filter((p) => slugs.includes(p.slug)).flatMap((p) => p.configs.filter((f) => f.bhk === 2).map((f) => f.price)));
  expect(meta.title).toContain(`₹${Number((cheapest / 1e5).toFixed(1))} Lakh`);
});

test("thin and further pages are noindex at launch, and full ones are not", async () => {
  const listing = (await listingFor("panvel", "2-bhk"))!;
  const projects = await allProjects();
  const robotsOf = (over: object) => listingMeta({ ...listing, page: 1, ...over }, projects).robots;
  // Before launch the layout closes every page, and a page must not say anything weaker.
  expect(robotsOf({ shown: [] })).toBeUndefined();
  SITE.live = true;
  const closed = { index: false, follow: true };
  expect(robotsOf({ shown: listing.shown.slice(0, 2) })).toEqual(closed);
  expect(robotsOf({ page: 2 })).toEqual(closed);
  expect(robotsOf({ filter: undefined, shown: [] })).toEqual(closed);
  expect(robotsOf({})).toBeUndefined();
  expect((await nodeMetadata(params({ node: "panvel" }))).robots).toBeUndefined();
  // A thin filter has no page at all, and neither has a page past the end.
  expect(await listingFor("ulwe", "constructor")).toBeNull();
  expect(await pageNMetadata(params({ node: "panvel", n: "9" }))).toEqual({});
});

test("a project page states its facts, answers questions and links onwards", async () => {
  const full = (await allProjects()).find((p) => p.tier === "full")!;
  const page = await html(ProjectPage(params({ slug: full.slug })));
  for (const part of [`${full.name} is a`, "Questions buyers ask", `What does a flat in ${full.name} cost?`, "is a placeholder, not a real registration", "Nearby areas", 'href="/navi-mumbai"']) expect(page).toContain(part);
  const register = await html(ProjectPage(params({ slug: "filed-only" })));
  expect(register).toContain("The possession date given is Mar 2029. Its MahaRERA registration number is TEST-filed-only. We last read its MahaRERA record on");
  expect(register).toContain('href="https://example.test/filed-only"');
  expect(register).toContain('href="https://example.test/record"');
  expect(register).toContain("Yes, under number TEST-filed-only.");
  expect(register).not.toMatch(/What does a flat in|Request a call back|₹0|NaN|undefined/);
});

test("lists end with links to filters, rates and neighbouring areas that exist", async () => {
  const page = await html(FilterPage(params({ node: "panvel", filter: "2-bhk" })));
  const below = page.slice(page.indexOf("More in Panvel"), page.indexOf('<footer'));
  expect(below).toContain('href="/navi-mumbai/kharghar"');
  expect(below).not.toContain('href="/navi-mumbai/panvel/2-bhk"');
  const built = Object.values(await pageIndex()).flat().map((e) => e.path);
  expect(below.includes('href="/navi-mumbai/panvel/property-rates"')).toBe(built.includes("/navi-mumbai/panvel/property-rates"));
  for (const [, path] of below.matchAll(/href="(\/compare\/[^"]+|\/navi-mumbai\/near\/[^"]+)"/g)) expect(built).toContain(path);
});

test("the validator finds what is wrong", () => {
  expect(problems("{")).toEqual(["does not parse"]);
  expect(problems('{"@type":"WebSite","name":"x","url":"/x"}')).toEqual(["no @context", "WebSite: no publisher", "WebSite: url is not a full address"]);
});

test("every block of structured data is sound", async () => {
  const pages: Record<string, Promise<React.ReactNode>> = {
    full: ProjectPage(params({ slug: (await allProjects())[0].slug })),
    register: ProjectPage(params({ slug: "filed-only" })),
    node: NodePage(params({ node: "ulwe" })),
    filter: FilterPage(params({ node: "panvel", filter: "2-bhk" })),
    hub: HubPage(),
    rates: RatesPage(params({ node: "panvel" })),
    station: StationPage(params({ station: (await stationPages())[0].slug })),
    developer: DeveloperPage(params({ name: (await developerPages())[0].slug })),
    pair: ComparePair(params({ pair: (await comparisons())[0].slug })),
    calculator: Promise.resolve(CalculatorPage()),
    data: Promise.resolve(DataPage()),
  };
  for (const [name, page] of Object.entries(pages)) {
    const found = blocks(await html(page));
    expect(found.length, name).toBeGreaterThan(0);
    for (const b of found) expect(problems(b), `${name}: ${b.slice(0, 80)}`).toEqual([]);
  }
  for (const d of siteData()) expect(problems(jsonLd(d).__html)).toEqual([]);
  const block = JSON.parse(blocks(await html(ProjectPage(params({ slug: "filed-only" }))))[0]);
  expect(block).toMatchObject({ "@type": "WebPage", mainEntity: { numberOfAccommodationUnits: 120, identifier: [{ value: "TEST-filed-only" }], additionalProperty: [{ value: "2029-03" }] } });
  expect(block.offers).toBeUndefined();
});

test("llms.txt is a 404 before launch and counts the catalogue after", async () => {
  expect((await llms()).status).toBe(404);
  SITE.live = true;
  const res = await llms();
  expect(res.headers.get("content-type")).toMatch(/^text\/plain/);
  const text = await res.text();
  expect(text).toContain(`Projects listed: ${(await allProjects()).length}.`);
  expect(text).toMatch(/## How to cite[\s\S]+## Not covered/);
  expect(text).not.toMatch(/undefined|null|\[object/);
});

test("IndexNow is silent until launch, then sends each page once and never throws", async () => {
  const send = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", send);
  vi.stubEnv("INDEXNOW_KEY", "test-key-12345");
  await indexNow(["/projects/a"]);
  expect((await keyFile()).status).toBe(404);
  SITE.live = true;
  vi.stubEnv("INDEXNOW_KEY", "");
  await indexNow(["/projects/a"]);
  expect((await keyFile()).status).toBe(404);
  expect(send).not.toHaveBeenCalled();

  vi.stubEnv("INDEXNOW_KEY", "test-key-12345");
  expect(await (await keyFile()).text()).toBe("test-key-12345");
  await indexNow([]);
  expect(send).not.toHaveBeenCalled();
  await indexNow(["/projects/a", "/projects/a", "/projects/b", "https://elsewhere.test/", "//elsewhere.test/"]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(send.mock.calls[0][1].body))).toMatchObject({ keyLocation: `${SITE.url}/indexnow-key.txt`, urlList: [`${SITE.url}/projects/a`, `${SITE.url}/projects/b`] });
  await indexNow(Array.from({ length: 10_001 }, (_, i) => `/projects/${i}`));
  expect(send).toHaveBeenCalledTimes(3);

  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
  await expect(indexNow(["/projects/a"])).resolves.toBeUndefined();
});

test("each project has a share image, and an unknown one a 404", async () => {
  const res = await shareImage(params({ slug: "filed-only" }));
  const png = Buffer.from(await res.arrayBuffer());
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  expect((await shareImage(params({ slug: "nope" }))).status).toBe(404);
});

// Last, because it fills the database.
test("no sitemap file holds more than the limit", async () => {
  SITE.live = true;
  await q(`insert into projects (slug, node, tier, published, lat, lon, position_checked)
    select 'many-' || n, 'ulwe', 'register', true, 18.97, 73.02, true from generate_series(1, ${FILE_LIMIT}) n`);
  await q(`insert into project_register (project_id, name, developer, status, price_source, read_on)
    select id, slug, 'B', 'ready', 'MahaRERA', current_date from projects where slug like 'many-%'`);
  await q("insert into phases (project_id, rera_no, qr_url) select id, 'X' || id, 'https://example.test/' || id from projects where slug like 'many-%'");
  invalidateCatalogue();
  expect((await sitemapFiles()).map((f) => f.path)).toContain("/sitemaps/projects-2.xml");
  const [one, two] = await Promise.all(["projects.xml", "projects-2.xml"].map(async (f) => locs(await (await file(f)).text())));
  expect(one).toHaveLength(FILE_LIMIT);
  expect(new Set([...one, ...two]).size).toBe((await allProjects()).length);
}, 120_000);
