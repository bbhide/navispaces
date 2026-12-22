import { filtersFor } from "@/components/NodeListing";
import { allCards, allProjects } from "@/lib/catalog";
import { PAGE_FILTERS } from "@/lib/filters";
import { publishedGuides } from "@/lib/guides";
import { allNodes } from "@/lib/nodes";
import { pageIndex } from "@/lib/page-index";
import { SITE } from "@/lib/site";

/** `lastModified` is left out where no true date is known: a made-up one teaches crawlers to ignore them all. */
export interface Entry { path: string; lastModified?: Date }

/** Search engines accept 50,000 addresses a file. Smaller ones show sooner which pages are not being indexed. */
export const FILE_LIMIT = 5000;

/** The page types lib/page-index.ts lists. */
export const GROUPS = ["hubs", "rates", "stations", "developers", "comparisons", "tools"] as const;

const newest = (dates: Date[]) => (dates.length ? new Date(dates.reduce((m, d) => Math.max(m, d.getTime()), 0)) : undefined);

export async function projects(): Promise<Entry[]> {
  return (await allProjects()).map((p) => ({ path: `/projects/${p.slug}`, lastModified: new Date(p.updatedAt) }));
}

/** Areas with something in them, and their filter pages. Each is as new as the newest project it shows. */
export async function areas(): Promise<Entry[]> {
  const [all, cards, nodes] = await Promise.all([allProjects(), allCards(), allNodes()]);
  const changed = new Map(all.map((p) => [p.slug, new Date(p.updatedAt)]));
  const entries = await Promise.all(nodes.map(async (n) => {
    const own = cards.filter((c) => c.node === n.slug);
    if (!own.length) return [];
    const date = (list: typeof own) => newest(list.map((c) => changed.get(c.slug)!));
    const filters = (await filtersFor(n.slug)).map((f) => ({ path: `/navi-mumbai/${n.slug}/${f}`, lastModified: date(own.filter(PAGE_FILTERS[f].test)) }));
    return [{ path: `/navi-mumbai/${n.slug}`, lastModified: date(own) }, ...filters];
  }));
  return entries.flat();
}

async function guides(): Promise<Entry[]> {
  return publishedGuides().map((g) => ({ path: `/guides/${g.slug}`, lastModified: new Date(g.updated) }));
}

async function fixed(): Promise<Entry[]> {
  const written = publishedGuides();
  return [
    { path: "/", lastModified: newest((await allProjects()).map((p) => new Date(p.updatedAt))) },
    { path: "/compare" }, { path: "/about" }, { path: "/method" }, { path: "/privacy" }, { path: "/terms" },
    // With no guides that page says so, which is not worth finding.
    ...(written.length ? [{ path: "/guides", lastModified: newest(written.map((g) => new Date(g.updated))) }] : []),
  ];
}

/** One sitemap for each, so that an indexing problem shows up per page type. */
const TYPES: Record<string, () => Promise<Entry[]>> = {
  projects,
  areas,
  ...Object.fromEntries(GROUPS.map((g) => [g, async () => (await pageIndex())[g]])),
  guides,
  static: fixed,
};

const file = (all: Entry[], n: number) => all.slice((n - 1) * FILE_LIMIT, n * FILE_LIMIT);

/** "projects.xml", then "projects-2.xml" and so on. Null when there is no such file, or nothing in it. */
export async function sitemapFile(name: string): Promise<Entry[] | null> {
  const m = /^([a-z]+)(?:-([2-9]|[1-9]\d{1,3}))?\.xml$/.exec(name);
  if (!m || !Object.hasOwn(TYPES, m[1])) return null;
  const part = file(await TYPES[m[1]](), Number(m[2] ?? 1));
  return part.length ? part : null;
}

/** Every file that has something in it, with the date of the newest page inside. */
export async function sitemapFiles(): Promise<Entry[]> {
  const files = await Promise.all(Object.entries(TYPES).map(async ([type, load]) => {
    const all = await load();
    return Array.from({ length: Math.ceil(all.length / FILE_LIMIT) }, (_, i) => ({
      path: `/sitemaps/${type}${i ? `-${i + 1}` : ""}.xml`,
      lastModified: newest(file(all, i + 1).flatMap((e) => e.lastModified ?? [])),
    }));
  }));
  return files.flat();
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function sitemapXml(kind: "urlset" | "sitemapindex", entries: Entry[]): Response {
  const item = kind === "urlset" ? "url" : "sitemap";
  const rows = entries.map((e) =>
    `<${item}><loc>${escape(SITE.url + e.path)}</loc>${e.lastModified ? `<lastmod>${e.lastModified.toISOString()}</lastmod>` : ""}</${item}>`);
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<${kind} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</${kind}>\n`,
    { headers: { "content-type": "application/xml; charset=utf-8" } },
  );
}
