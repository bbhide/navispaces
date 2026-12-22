import type { MetadataRoute } from "next";

/**
 * Prototype: everything is closed to crawlers because the data is sample data.
 * The launch file allows the site and blocks only /desk, /api and /compare, and names the sitemap.
 */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}
