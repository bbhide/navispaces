import { SITE } from "./site";

const PER_CALL = 30; // a safe number of addresses for one call on any Cloudflare plan

/**
 * Drops these pages from Cloudflare's cache, so a saved change shows at once. Does nothing until CF_ZONE_ID and
 * CF_PURGE_TOKEN are set. Never throws: a failed purge only means the old page is served until it expires.
 */
export async function purgePaths(paths: string[]): Promise<void> {
  const zone = process.env.CF_ZONE_ID;
  const token = process.env.CF_PURGE_TOKEN;
  if (!zone || !token) return;
  const files = [...new Set(paths)].map((p) => new URL(p, SITE.url).href);
  const calls: string[][] = [];
  for (let i = 0; i < files.length; i += PER_CALL) calls.push(files.slice(i, i + PER_CALL));
  await Promise.all(calls.map(async (part) => {
    try {
      const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${zone}/purge_cache`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ files: part }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) console.error(`Cloudflare did not clear its cache: ${res.status}`);
    } catch (e) {
      console.error("Cloudflare did not clear its cache:", e instanceof Error ? e.message : e);
    }
  }));
}
