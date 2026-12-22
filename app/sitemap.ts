import type { MetadataRoute } from "next";
import { filtersFor } from "@/components/NodeListing";
import { allCards, allProjects } from "@/lib/catalog";
import { allNodes } from "@/lib/nodes";
import { SITE } from "@/lib/site";

// Read when asked, so it never holds what the build machine's database had.
export const dynamic = "force-dynamic";

/** One entry per page that deserves to be found. Map state, thin filter pages and empty nodes never appear here. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const u = (path: string) => `${SITE.url}${path}`;
  const [projects, cards, all] = await Promise.all([allProjects(), allCards(), allNodes()]);
  const nodes = all.filter((n) => cards.some((c) => c.node === n.slug));
  const filters = await Promise.all(nodes.map(async (n) => (await filtersFor(n.slug)).map((f) => `/navi-mumbai/${n.slug}/${f}`)));
  return [
    { url: u("/"), changeFrequency: "daily", priority: 1 },
    ...nodes.map((n) => ({ url: u(`/navi-mumbai/${n.slug}`), changeFrequency: "daily" as const, priority: 0.9 })),
    ...filters.flat().map((path) => ({ url: u(path), changeFrequency: "weekly" as const, priority: 0.7 })),
    ...projects.map((p) => ({ url: u(`/projects/${p.slug}`), lastModified: p.updatedAt, changeFrequency: "weekly" as const, priority: 0.8 })),
  ];
}
