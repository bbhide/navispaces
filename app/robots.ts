import type { MetadataRoute } from "next";
import { launchRobots } from "@/lib/seo";
import { SITE } from "@/lib/site";

/** Until launch everything is closed to crawlers, because the data is sample data. */
export default function robots(): MetadataRoute.Robots {
  return SITE.live ? launchRobots() : { rules: [{ userAgent: "*", disallow: "/" }] };
}
