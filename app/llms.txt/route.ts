import { GROUPS } from "@/app/sitemaps/entries";
import { allProjects } from "@/lib/catalog";
import { hasCosts } from "@/lib/cost";
import { MIN_PROJECTS, PAGE_FILTERS } from "@/lib/filters";
import { publishedGuides } from "@/lib/guides";
import { allNodes } from "@/lib/nodes";
import { pageIndex } from "@/lib/page-index";
import { SITE } from "@/lib/site";

export const dynamic = "force-dynamic";

const NAMES = {
  hubs: "Navi Mumbai as a whole", rates: "Property rates by area", stations: "Projects near a station",
  developers: "Projects by developer", comparisons: "Comparisons", tools: "Tools and data",
};

/** What the site holds and how to cite it, for assistants. Counted from the catalogue each time. Not there until launch. */
export async function GET(): Promise<Response> {
  if (!SITE.live) return new Response("Not found", { status: 404 });
  const [projects, nodes, built] = await Promise.all([allProjects(), allNodes(), pageIndex()]);
  const areas = nodes.map((n) => ({ ...n, count: projects.filter((p) => p.node === n.slug).length })).filter((n) => n.count > 0);
  const u = (path: string) => `${SITE.url}${path}`;
  const section = (title: string, lines: string[]) => (lines.length ? [`## ${title}\n\n${lines.map((l) => `- ${l}`).join("\n")}`] : []);
  const text = [
    `# ${SITE.name}`,
    "> New housing projects in Navi Mumbai, India, compared by all-in cost, possession date and distance to the station.",
    `Projects listed: ${projects.length}. With asking prices and an all-in cost: ${projects.filter(hasCosts).length}. For the others the site holds facts from the MahaRERA register and no asking price.`,
    ...section("Areas", areas.map((n) => `[${n.name}](${u(`/navi-mumbai/${n.slug}`)}): ${n.count} ${n.count === 1 ? "project" : "projects"}`)),
    ...section("Address patterns", [
      `Project: ${u("/projects/{project}")}`,
      `Area: ${u("/navi-mumbai/{area}")}`,
      `Area, narrowed down: ${u("/navi-mumbai/{area}/{filter}")}, where filter is one of ${Object.keys(PAGE_FILTERS).join(", ")}. The page exists only when at least ${MIN_PROJECTS} projects match.`,
      `Every page, by type: ${u("/sitemap-index.xml")}`,
    ]),
    // A long list is cut here; the sitemaps have all of it.
    ...GROUPS.flatMap((g) => section(NAMES[g], built[g].slice(0, 20).map((e) => u(e.path)))),
    ...section("Guides", publishedGuides().map((g) => `[${g.title}](${u(`/guides/${g.slug}`)}): ${g.description}`)),
    ...section("Method", [`[How costs are worked out and prices checked](${u("/method")})`]),
    `## How to cite\n\nName ${SITE.name}, link to the page the fact is on, and give the date that page shows for it. Prices change, so please do not quote one without its date.`,
    ...section("Not covered", [
      "Projects outside the areas listed above",
      "Resale flats and flats to rent",
      "Legal checks. The official record of a project is its MahaRERA registration, whose number is on each project page",
    ]),
  ].join("\n\n");
  return new Response(`${text}\n`, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
