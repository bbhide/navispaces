import { SITE } from "./site";

/**
 * Tells Bing and the other IndexNow engines which pages changed, so they need not wait for their next visit.
 * Google does not take part. The engines check that we own the site by reading the key at KEY_PATH, which has to
 * be at the top level to speak for every address.
 */
const ENDPOINT = "https://api.indexnow.org/indexnow";
export const KEY_PATH = "/indexnow-key.txt";
/** The protocol's limit for one request. */
const BATCH = 10_000;

/** The key, or null when IndexNow is off: before launch, or with no usable key in the environment. */
export function indexNowKey(): string | null {
  const key = process.env.INDEXNOW_KEY ?? "";
  return SITE.live && /^[A-Za-z0-9-]{8,128}$/.test(key) ? key : null;
}

/** Send the paths of pages that changed, such as "/projects/x". Safe to call anywhere: it never throws. */
export async function indexNow(paths: string[]): Promise<void> {
  const key = indexNowKey();
  if (!key) return;
  const urls = [...new Set(paths.filter((p) => /^\/(?!\/)/.test(p)))].map((p) => SITE.url + p);
  for (let i = 0; i < urls.length; i += BATCH) {
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify({ host: new URL(SITE.url).host, key, keyLocation: SITE.url + KEY_PATH, urlList: urls.slice(i, i + BATCH) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) console.error(`IndexNow answered ${res.status}.`);
    } catch (e) {
      console.error("IndexNow could not be reached.", e instanceof Error ? e.message : e);
    }
  }
}
