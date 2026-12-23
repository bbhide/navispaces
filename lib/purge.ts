import { SITE } from "./site";

/** Addresses in one call. Cloudflare allows 100 on every plan (its documentation, December 2026); this is well inside it. */
export const PER_CALL = 30;
/** More addresses than this are not worth naming, and the whole cache goes. A save of one project at full size is a few hundred. */
export const MOST = 600;

/** Whether a purge can be asked for: both CF_ZONE_ID and CF_PURGE_TOKEN are set. */
export const purgeReady = () => Boolean(process.env.CF_ZONE_ID && process.env.CF_PURGE_TOKEN);

/**
 * Drops these pages from Cloudflare's cache, so a saved change shows at once: a call for every 30, one after another.
 * Does nothing until purgeReady(). Never throws: a failed purge only means the old page is served until it expires.
 */
export async function purgePaths(paths: string[]): Promise<void> {
  const files = [...new Set(paths)].map((p) => new URL(p, SITE.url).href);
  if (files.length > MOST) return void (await purgeEverything());
  for (let i = 0; i < files.length; i += PER_CALL) {
    // Not reached at all: the rest would only keep whoever is saving waiting for as many time-outs.
    if (!(await purge({ files: files.slice(i, i + PER_CALL) }))) return;
  }
}

export const purgeEverything = () => purge({ purge_everything: true });

/** False when Cloudflare could not be reached. */
async function purge(body: { files: string[] } | { purge_everything: true }): Promise<boolean> {
  if (!purgeReady()) return true;
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${process.env.CF_ZONE_ID}/purge_cache`, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.CF_PURGE_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    // It can answer 200 and still have refused some or all of the addresses.
    const reply = (await res.json().catch(() => null)) as { success?: boolean; errors?: { code?: number }[] } | null;
    if (!res.ok || reply?.success !== true) {
      const codes = (reply?.errors ?? []).map((e) => e.code).filter(Number.isInteger).slice(0, 5);
      console.error(`Cloudflare did not clear its cache: HTTP ${res.status}${codes.length ? `, code ${codes.join(", ")}` : ""}`);
    }
    return true;
  } catch (e) {
    console.error("Cloudflare did not clear its cache:", e instanceof Error ? e.message : e);
    return false;
  }
}
