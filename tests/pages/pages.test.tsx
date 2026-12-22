import { Suspense } from "react";
import { prerender } from "react-dom/static";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import PairPage from "@/app/compare/[pair]/page";
import DataPage from "@/app/data/page";
import { GET as csv } from "@/app/data/navi-mumbai-rates.csv/route";
import { GET as json } from "@/app/data/navi-mumbai-rates.json/route";
import DeveloperRoute from "@/app/developers/[name]/page";
import HubPage from "@/app/navi-mumbai/page";
import RatesPage, { generateMetadata as ratesMetadata } from "@/app/navi-mumbai/[node]/property-rates/page";
import NearStationPage from "@/app/navi-mumbai/near/[station]/page";
import StampDutyPage from "@/app/tools/stamp-duty-calculator-maharashtra/page";
import { dutyWorking } from "@/app/tools/stamp-duty-calculator-maharashtra/working";
import { AuthProvider } from "@/components/Auth";
import { CompareProvider } from "@/components/Compare";
import { allProjects, invalidateCatalogue } from "@/lib/catalog";
import { allInCost } from "@/lib/cost";
import { q } from "@/lib/db";
import { developerPages } from "@/lib/developers";
import { rupees } from "@/lib/format";
import { pageIndex } from "@/lib/page-index";
import { CSV_COLUMNS, middle } from "@/lib/rates";
import { stationPages } from "@/lib/stations";

vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ push() {} }), usePathname: () => "/" }));
// The shipped list is empty; one chosen pair and one that names a project which is not public.
vi.mock("@/data/compare-pairs.json", () => ({
  default: [["sahyadri-greens-panvel", "hillcrest-kharghar"], ["sahyadri-greens-panvel", "no-such-project"]],
}));

async function html(page: Promise<React.ReactNode> | React.ReactNode): Promise<string> {
  const node = await page;
  const { prelude } = await prerender(<Suspense><AuthProvider><CompareProvider>{node}</CompareProvider></AuthProvider></Suspense>);
  return (await new Response(prelude as ReadableStream).text()).replaceAll("<!-- -->", "");
}
const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
const digest = (p: Promise<unknown>) => p.then(() => "rendered", (e: { digest?: string }) => e.digest ?? String(e));
const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";

/** The page at an address the index lists. */
function render(path: string): Promise<React.ReactNode> | React.ReactNode {
  let m;
  if (path === "/navi-mumbai") return HubPage();
  if ((m = path.match(/^\/navi-mumbai\/near\/(.+)$/))) return NearStationPage(params({ station: m[1] }));
  if ((m = path.match(/^\/navi-mumbai\/(.+)\/property-rates$/))) return RatesPage(params({ node: m[1] }));
  if ((m = path.match(/^\/developers\/(.+)$/))) return DeveloperRoute(params({ name: m[1] }));
  if ((m = path.match(/^\/compare\/(.+)$/))) return PairPage(params({ pair: m[1] }));
  if (path === "/data") return DataPage();
  if (path === "/tools/stamp-duty-calculator-maharashtra") return StampDutyPage();
  throw new Error(`Unknown address ${path}`);
}

const everyPath = async () => Object.values(await pageIndex()).flat().map((e) => e.path);

beforeAll(async () => {
  await allProjects(); // loads the sample
  await q(
    `insert into registered_prices (project_id, quarter, rate, sales)
     select id, date '2026-07-01', v.rate, v.sales from projects
     join (values ('sahyadri-greens-panvel', 9000, 2), ('gadhi-riverside-panvel', 10000, 5)) as v(slug, rate, sales) using (slug)`,
  );
});
beforeEach(() => invalidateCatalogue());

describe("with the sample catalogue", () => {
  test("every listed page renders, with a table and breadcrumbs", async () => {
    const index = await pageIndex();
    expect(index.rates.map((r) => r.path)).toContain("/navi-mumbai/panvel/property-rates");
    expect(index.developers.map((r) => r.path)).toEqual(["/developers/kalinga-realty", "/developers/northbay-developers", "/developers/tarang-group"]);
    expect(index.stations.length).toBeGreaterThan(0);
    expect(index.comparisons.map((r) => r.path)).toContain("/compare/kharghar-vs-panvel");
    expect(index.comparisons.map((r) => r.path)).toContain("/compare/sahyadri-greens-panvel-vs-hillcrest-kharghar");
    expect(index.comparisons.map((r) => r.path).join()).not.toContain("no-such-project");
    for (const entry of Object.values(index).flat()) {
      expect(Number.isNaN(entry.lastModified.getTime())).toBe(false);
      const page = await html(render(entry.path));
      expect(page, entry.path).toContain("<table");
      expect(page, entry.path).toContain("BreadcrumbList");
      expect(page, entry.path).not.toMatch(/NaN|undefined|Infinity|\[object/);
    }
  });

  test("a rate page keeps registered sales apart from asking prices", async () => {
    const page = await html(RatesPage(params({ node: "panvel" })));
    expect(page).toContain("Asking rates now");
    expect(page).toContain("Registered sales by quarter");
    expect(page).toContain("How to cite");
    expect(page).toContain('href="/method"');
    // 2 sales at 9,000 and 5 at 10,000: the middle sale is at 10,000.
    expect(page).toMatch(/Jul 2026 quarter<\/th><td>₹10,000<\/td><td>7<\/td><td>2<\/td>/);
    expect((await ratesMetadata(params({ node: "panvel" }))).title).toBe("Panvel Property Rates 2026: ₹11,400 per sq ft");
    expect(middle([{ value: 10, weight: 1 }, { value: 20, weight: 1 }])).toBe(15);
  });

  test("unknown addresses are 404 and a reversed pair redirects", async () => {
    expect(await digest(RatesPage(params({ node: "nowhere" })))).toBe(NOT_FOUND);
    expect(await digest(NearStationPage(params({ station: "nowhere-station" })))).toBe(NOT_FOUND);
    expect(await digest(DeveloperRoute(params({ name: "savli-homes" })))).toBe(NOT_FOUND); // two projects only
    expect(await digest(PairPage(params({ pair: "panvel-vs-panvel" })))).toBe(NOT_FOUND);
    expect(await digest(PairPage(params({ pair: "panvel-vs-kharghar" })))).toContain("/compare/kharghar-vs-panvel;308");
  });

  test("the CSV and JSON hold what the database holds", async () => {
    const response = await csv();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    const lines = (await response.text()).trim().split("\r\n");
    expect(lines[0]).toBe(CSV_COLUMNS.join(","));
    const body = (await (await json()).json()) as { licence: { name: string }; rows: Record<string, unknown>[] };
    expect(body.licence.name).toBe("CC BY 4.0");
    expect(body.rows.length).toBe(lines.length - 1);

    const trend = await q<{ node: string; year: number; rate: number }>("select node, year, rate from node_rates order by node, year");
    const got = body.rows.filter((r) => r.measure === "locality").map((r) => ({ node: r.area_slug, year: Number(r.period), rate: r.rate_per_sqft_carpet }));
    expect(got.sort((a, b) => String(a.node).localeCompare(String(b.node)) || a.year - b.year)).toEqual(trend);

    const [asking] = await q<{ low: number; high: number; n: number }>(
      `select min(s.rate_per_sqft)::int as low, max(s.rate_per_sqft)::int as high, count(*)::int as n
       from project_staff s join projects p on p.id = s.project_id where p.node = 'panvel' and p.published`,
    );
    expect(lines.find((l) => l.startsWith("panvel,Panvel,asking_lowest,"))).toContain(`,${asking.low},${asking.n},projects,`);
    expect(lines.find((l) => l.startsWith("panvel,Panvel,asking_highest,"))).toContain(`,${asking.high},${asking.n},projects,`);
    expect(lines).toContain("panvel,Panvel,registered_middle,2026-07-01,10000,7,sales,Registered agreements");

    const data = await html(DataPage());
    expect(data).toContain('"@type":"Dataset"');
    expect(data).toContain("creativecommons.org/licenses/by/4.0/");
  });

  test("stamp duty figures are those of lib/cost", () => {
    for (const [value, carpet, woman, ready] of [[2500000, 400, false, false], [7500000, 650, true, false], [15000000, 1100, false, true]] as const) {
      const expected = allInCost(
        { status: ready ? "ready" : "under-construction", floorRise: 0, floorRiseFrom: 1, parking: 0, otherCharges: 0 },
        { carpet, price: value },
        { floor: 0, parking: false, woman },
      );
      const got = dutyWorking({ value, carpet, woman, ready });
      for (const l of got.lines) expect(l.amount).toBe(expected.lines.find((x) => x.label === l.label)!.amount);
      expect(got.total).toBeCloseTo(expected.total - value, 4);
    }
  });

  test("the calculator says the rates are not confirmed", async () => {
    const page = await html(StampDutyPage());
    expect(page).toContain("still to be confirmed");
    expect(page).not.toContain("Rates confirmed by an accountant");
    expect(page).toContain(rupees(dutyWorking({ value: 7500000, carpet: 650, woman: false, ready: false }).total));
  });
});

// Each case cuts the catalogue down further, so the order matters.
describe("with a cut-down catalogue", () => {
  const unpublishAllBut = async (slugs: string[]) => {
    await q("update projects set published = (slug = any($1))", [slugs]);
    invalidateCatalogue();
  };

  test("two projects in each place is not enough for any page built on them", async () => {
    const stations = await stationPages();
    const developers = await developerPages();
    await unpublishAllBut(["sahyadri-greens-panvel", "gadhi-riverside-panvel", "hillcrest-kharghar", "harbour-crest-ulwe"]);
    const index = await pageIndex();
    expect(index.hubs.length).toBe(1);
    expect(index.rates).toEqual([]);
    expect(index.developers).toEqual([]);
    expect(index.stations).toEqual([]);
    // Only the pair staff chose is left: no area has three.
    expect(index.comparisons.map((c) => c.path)).toEqual(["/compare/sahyadri-greens-panvel-vs-hillcrest-kharghar"]);
    expect(index.tools.map((t) => t.path)).toEqual(["/tools/stamp-duty-calculator-maharashtra"]);
    for (const s of stations) expect(await digest(NearStationPage(params({ station: s.slug })))).toBe(NOT_FOUND);
    for (const d of developers) expect(await digest(DeveloperRoute(params({ name: d.slug })))).toBe(NOT_FOUND);
    expect(await digest(RatesPage(params({ node: "panvel" })))).toBe(NOT_FOUND);
    expect(await digest(PairPage(params({ pair: "kharghar-vs-panvel" })))).toBe(NOT_FOUND);
    expect(await digest(DataPage())).toBe(NOT_FOUND);
    expect((await csv()).status).toBe(404);
    expect((await json()).status).toBe(404);
  });

  test("with fewer than three in all there is no hub, and nothing listed fails to render", async () => {
    await unpublishAllBut(["harbour-crest-ulwe", "hillcrest-kharghar"]);
    expect((await pageIndex()).hubs).toEqual([]);
    expect(await digest(HubPage())).toBe(NOT_FOUND);
    for (const path of await everyPath()) expect(await digest(Promise.resolve(render(path)))).toBe("rendered");
  });
});
