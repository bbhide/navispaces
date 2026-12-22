import type { MetadataRoute } from "next";
import { filtersFor } from "@/components/NodeListing";
import { allProjects, NODE_KEYS } from "@/lib/catalog";
import { SITE } from "@/lib/site";

/** One entry per page that deserves to be found. Map state and thin filter pages never appear here. */
export default function sitemap(): MetadataRoute.Sitemap {
  const u = (path: string) => `${SITE.url}${path}`;
  return [
    { url: u("/"), changeFrequency: "daily", priority: 1 },
    ...NODE_KEYS.map((n) => ({ url: u(`/navi-mumbai/${n}`), changeFrequency: "daily" as const, priority: 0.9 })),
    ...NODE_KEYS.flatMap((n) => filtersFor(n).map((f) => ({ url: u(`/navi-mumbai/${n}/${f}`), changeFrequency: "weekly" as const, priority: 0.7 }))),
    ...allProjects().map((p) => ({ url: u(`/projects/${p.slug}`), lastModified: p.lastChecked, changeFrequency: "weekly" as const, priority: 0.8 })),
  ];
}
