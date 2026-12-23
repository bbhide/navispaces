import QRCode from "qrcode";
import { Suspense } from "react";
import { prerender } from "react-dom/static";
import { beforeAll, expect, test, vi } from "vitest";

// A build for the real site, with every fact given. Set before anything reads lib/site.ts.
vi.hoisted(() => {
  Object.assign(process.env, {
    SITE_LIVE: "1", AGENT_RERA_NUMBER: "A00000000001", LEGAL_ENTITY_NAME: "Test Company LLP", REGISTERED_ADDRESS: "1 Test Road, Panvel",
    GRIEVANCE_OFFICER: "Test Officer", GRIEVANCE_EMAIL: "grievance@example.com", COMMISSION_DISCLOSURE: "Developers pay us a fee.",
    SMS_PROVIDER_NAME: "Test SMS", WHATSAPP_PROVIDER_NAME: "Test Messages", WHATSAPP_SALES_NUMBER: "+91 90000 00000", LEGAL_APPROVED: "1", RATES_CONFIRMED_ON: "2027-01-20",
  });
});
vi.mock("next/font/local", () => ({ default: () => ({ variable: "font", className: "font" }) }));
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push() {} }), usePathname: () => "/" }));

import About from "@/app/about/page";
import Compare from "@/app/compare/page";
import Pair from "@/app/compare/[pair]/page";
import DataPage from "@/app/data/page";
import { GET as csv } from "@/app/data/navi-mumbai-rates.csv/route";
import { GET as json } from "@/app/data/navi-mumbai-rates.json/route";
import Developer from "@/app/developers/[name]/page";
import Guides from "@/app/guides/page";
import Layout, { metadata } from "@/app/layout";
import { GET as llms } from "@/app/llms.txt/route";
import Method from "@/app/method/page";
import Hub from "@/app/navi-mumbai/page";
import Filter from "@/app/navi-mumbai/[node]/[filter]/page";
import Area from "@/app/navi-mumbai/[node]/page";
import Rates from "@/app/navi-mumbai/[node]/property-rates/page";
import Station from "@/app/navi-mumbai/near/[station]/page";
import NotFound from "@/app/not-found";
import Home from "@/app/page";
import Privacy from "@/app/privacy/page";
import ProjectPage, { generateMetadata } from "@/app/projects/[slug]/page";
import Saved from "@/app/saved/page";
import Terms from "@/app/terms/page";
import Calculator from "@/app/tools/stamp-duty-calculator-maharashtra/page";
import { AuthProvider } from "@/components/Auth";
import { CompareProvider } from "@/components/Compare";
import { allProjects, invalidateCatalogue } from "@/lib/catalog";
import { q } from "@/lib/db";
import { developerPages } from "@/lib/developers";
import { siteData } from "@/lib/seo";
import { SITE } from "@/lib/site";
import { stationPages } from "@/lib/stations";
import { call } from "../helpers";

const FULL = "hillcrest-kharghar", REGISTER = "sahyadri-greens-panvel";
const QR = (slug: string) => `https://maharerait.maharashtra.gov.in/public/project/view/${slug.length}`;

async function text(node: React.ReactNode): Promise<string> {
  const { prelude } = await prerender(node);
  return (await new Response(prelude as ReadableStream).text()).replaceAll("<!-- -->", "");
}
const html = async (page: Promise<React.ReactNode> | React.ReactNode) =>
  text(<Suspense><AuthProvider><CompareProvider>{await page}</CompareProvider></AuthProvider></Suspense>);
const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
const search = <T,>(p: T) => ({ searchParams: Promise.resolve(p) });
const project = (slug: string) => html(ProjectPage(params({ slug })));

// The invented catalogue, turned into rows no different from real ones.
beforeAll(async () => {
  await allProjects();
  await q("update projects set sample = false");
  await q("update node_rates set sample = false, source = 'Ready reckoner'");
  await q("update project_staff set price_source = 'Cost sheet from the developer', last_checked = current_date");
  await q("update project_register set read_on = current_date, price_source = 'Registered agreements'");
  await q("update price_points set source = 'Cost sheet from the developer'");
  await q("update phases set rera_no = replace(rera_no, 'SAMPLE-', '')");
  for (const slug of [FULL, REGISTER])
    await q("update phase_register set qr_url = $2 where phase_id in (select h.id from phases h join projects p on p.id = h.project_id where p.slug = $1)", [slug, QR(slug)]);
  await q("update projects set tier = 'register' where slug = $1", [REGISTER]);
  invalidateCatalogue();
});

test("no public page of a live site mentions a prototype, a sample or a missing fact", async () => {
  expect(SITE.live).toBe(true);
  const [station] = await stationPages();
  const [developer] = await developerPages();
  const pages: Record<string, () => Promise<string>> = {
    home: async () => html(Home(search({}))),
    layout: async () => text(Layout({ children: "page" })),
    metadata: async () => JSON.stringify([metadata, await generateMetadata(params({ slug: FULL })), await generateMetadata(params({ slug: REGISTER }))]),
    area: async () => html(Area(params({ node: "panvel" }))),
    filter: async () => html(Filter(params({ node: "kharghar", filter: "2-bhk" }))),
    rates: async () => html(Rates(params({ node: "panvel" }))),
    station: async () => html(Station(params({ station: station.slug }))),
    hub: async () => html(Hub()),
    developer: async () => html(Developer(params({ name: developer.slug }))),
    full: () => project(FULL),
    register: () => project(REGISTER),
    compare: async () => html(Compare(search({ p: `${FULL},karnala-heights-panvel` }))),
    pair: async () => html(Pair(params({ pair: "kharghar-vs-panvel" }))),
    calculator: async () => html(Calculator()),
    data: async () => html(DataPage()),
    csv: async () => (await csv()).text(),
    json: async () => (await json()).text(),
    llms: async () => (await llms()).text(),
    guides: async () => html(Guides()),
    saved: async () => (await call(async () => new Response(await html(Saved())))).text,
    about: async () => html(About()),
    method: async () => html(Method()),
    terms: async () => html(Terms()),
    privacy: async () => html(Privacy()),
    "not found": async () => html(NotFound()),
  };
  for (const [name, render] of Object.entries(pages)) {
    const page = await render();
    expect(page.length, name).toBeGreaterThan(100);
    expect(page.match(/.{0,60}(prototype|invented|sample|to be confirmed|to be added|awaiting legal|staff only).{0,40}/i)?.[0], name).toBeUndefined();
  }
});

test("a fact is shown wherever it belongs once it is given", async () => {
  const [about, privacy, terms] = [await html(About()), await html(Privacy()), await html(Terms())];
  for (const page of [about, privacy, terms]) {
    expect(page).toContain("Test Company LLP");
    expect(page).toContain("1 Test Road, Panvel");
    expect(page).toContain("MahaRERA agent registration: A00000000001"); // the footer
  }
  expect(about).toContain("Developers pay us a fee.");
  expect(about).not.toContain("will be shown here");
  for (const page of [privacy, terms]) {
    expect(page).toContain("Test Officer");
    expect(page).toContain("grievance@example.com");
  }
  expect(SITE.whatsapp).toBe("919000000000");
  expect(JSON.stringify(siteData())).toContain('"value":"A00000000001"');
});

test("the accountant's sign-off date is on both calculators and the method page", async () => {
  for (const page of [await html(Calculator()), await html(Method()), await project(FULL)]) expect(page).toMatch(/rates confirmed by an accountant on 20 Jan(uary)? 2027/i);
});

test("a project page in either tier shows its number, the register's address and a QR code that opens its record", async () => {
  for (const slug of [FULL, REGISTER]) {
    const page = await project(slug);
    const p = (await allProjects()).find((x) => x.slug === slug)!;
    expect(page).toContain(`<div class="rera-no">${p.reraNo}</div>`);
    expect(page).toContain(`<div class="rera-no"><a href="${QR(slug)}" rel="noopener">maharerait.maharashtra.gov.in</a></div>`);
    // The drawing is the one that encodes this project's address, so a phone that reads it lands on this record.
    const drawn = await QRCode.toString(QR(slug), { type: "svg", margin: 0, color: { dark: "#10261f", light: "#ffffff" } });
    expect(page).toContain(drawn.match(/<path stroke[^>]*d="([^"]+)"/)![1]);
  }
});
