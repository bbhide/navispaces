import type { MetadataRoute } from "next";
import { areas, FILE_LIMIT, projects } from "@/app/sitemaps/entries";
import { SITE } from "@/lib/site";

// Read when asked, so it never holds what the build machine's database had.
export const dynamic = "force-dynamic";

/**
 * /sitemap.xml: areas and projects in one short list. scripts/check-release.sh finds pages to test in it.
 * Search engines are sent to /sitemap-index.xml instead, which has every page type in its own file.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries = [{ path: "/" }, ...(await areas()), ...(await projects())];
  return entries.slice(0, FILE_LIMIT).map(({ path, ...rest }) => ({ url: `${SITE.url}${path}`, ...rest }));
}
