import { sitemapFile, sitemapXml } from "@/app/sitemaps/entries";
import { SITE } from "@/lib/site";

export const dynamic = "force-dynamic";

/** One page type's sitemap, such as /sitemaps/projects.xml. */
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const entries = SITE.live ? await sitemapFile((await params).file) : null;
  return entries ? sitemapXml("urlset", entries) : new Response("Not found", { status: 404 });
}
