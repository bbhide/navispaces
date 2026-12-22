import { sitemapFiles, sitemapXml } from "@/app/sitemaps/entries";
import { SITE } from "@/lib/site";

// Read when asked, so it never holds what the build machine's database had.
export const dynamic = "force-dynamic";

/** The list of sitemaps, which is what robots.txt names. Not there until launch. */
export async function GET(): Promise<Response> {
  if (!SITE.live) return new Response("Not found", { status: 404 });
  return sitemapXml("sitemapindex", await sitemapFiles());
}
